/**
 * Scénarios communs exécutés SÉPARÉMENT contre chaque contrat (BSC et TRON).
 * Les deux contrats sont indépendants : ce fichier ne fait que factoriser les tests.
 */
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { type Address, type Hex, encodeFunctionData, parseUnits, zeroAddress } from 'viem';
import { DAY, accounts, artifact, deploy, expectRevert, increaseTime, now, otherSigner, publicClient, read, ref, revert, send, signer, snapshot, wallet } from './chain.ts';

export interface Variant {
  label: string;
  contract: 'KolisEscrowBSC' | 'KolisEscrowTRON';
  decimals: number;
  domainChainId: bigint;
  /** Arguments du constructeur propres au réseau : (jeton principal, jeton secondaire éventuel). */
  networkArgs(primary: Address, secondary: Address): unknown[];
  /** Le contrat accepte-t-il le jeton secondaire (USDC BEP20 pour BSC) ? */
  secondaryAllowed: boolean;
}

const TIMELOCK = DAY;
const DISPUTE_WINDOW = 30n * DAY;
const APPEAL_WINDOW = 3n * DAY;
const PROTECTION = 21n * DAY;
const STATUS = { None: 0, Funded: 1, Disputed: 2, Released: 3, Refunded: 4, Split: 5 } as const;

export function runEscrowSuite(v: Variant) {
  const C = v.contract;
  let gov: Address, buyer: Address, seller: Address, feeTo: Address, arb1: Address, arb2: Address, arb3: Address, outsider: Address;
  let token: Address, token2: Address, escrow: Address;
  let base: string;
  let seq = 0;
  const units = (n: string) => parseUnits(n, v.decimals);

  async function deployEscrow(primary: Address, secondary: Address, arbitrators?: Address[]): Promise<Address> {
    return deploy(C, gov, [...v.networkArgs(primary, secondary), gov, signer.address, feeTo, arbitrators ?? [arb1, arb2, arb3], 2n, 3n, TIMELOCK, DISPUTE_WINDOW, APPEAL_WINDOW]);
  }

  interface Order {
    orderRef: Hex;
    buyer: Address;
    seller: Address;
    token: Address;
    amount: bigint;
    fee: bigint;
    protectionSeconds: bigint;
    expiry: bigint;
  }

  async function makeOrder(over: Partial<Order> = {}): Promise<Order> {
    return {
      orderRef: ref(`${v.label}-order-${++seq}`),
      buyer,
      seller,
      token,
      amount: units('25'),
      fee: units('1'),
      protectionSeconds: PROTECTION,
      expiry: (await now()) + 3600n,
      ...over
    };
  }

  async function sign(o: Order, opts: { by?: typeof signer; chainId?: bigint; contract?: Address } = {}): Promise<Hex> {
    return (opts.by ?? signer).signTypedData({
      domain: { name: C, version: '1', chainId: opts.chainId ?? v.domainChainId, verifyingContract: opts.contract ?? escrow },
      types: {
        Order: [
          { name: 'orderRef', type: 'bytes32' },
          { name: 'buyer', type: 'address' },
          { name: 'seller', type: 'address' },
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint256' },
          { name: 'fee', type: 'uint256' },
          { name: 'protectionSeconds', type: 'uint64' },
          { name: 'expiry', type: 'uint64' }
        ]
      },
      primaryType: 'Order',
      message: o
    });
  }

  async function fund(tok: Address, who: Address, amount: bigint, tokenArtifact = 'KolisTestStablecoin') {
    if (tokenArtifact === 'KolisTestStablecoin') await send(tokenArtifact, tok, who, 'faucet', [who, amount]);
    else await send(tokenArtifact, tok, who, 'mint', [who, amount]);
  }

  /** Approbation EXACTE (jamais illimitée) puis dépôt signé. */
  async function depositOrder(o: Order, opts: { escrowAddr?: Address; tokenArtifact?: string } = {}) {
    const target = opts.escrowAddr ?? escrow;
    const art = opts.tokenArtifact ?? 'KolisTestStablecoin';
    await fund(o.token, o.buyer, o.amount + o.fee, art);
    await send(art, o.token, o.buyer, 'approve', [target, o.amount + o.fee]);
    const sig = await sign(o, { contract: target });
    return send(C, target, o.buyer, 'deposit', [o, sig]);
  }

  const bal = (tok: Address, who: Address, art = 'KolisTestStablecoin') => read<bigint>(art, tok, 'balanceOf', [who]);
  const escrowOf = (r: Hex, at = escrow) => read<{ status: number; amount: bigint; fee: bigint; round: number; rulingFinalAt: bigint; seller: Address; feeRecipient: Address }>(C, at, 'getEscrow', [r]);

  before(async () => {
    [gov, buyer, seller, feeTo, arb1, arb2, arb3, outsider] = (await accounts()) as [Address, Address, Address, Address, Address, Address, Address, Address];
    token = await deploy('KolisTestStablecoin', gov, [`KOLIS TEST USDT (${v.label}, sans valeur)`, 'tUSDT', v.decimals]);
    token2 = await deploy('KolisTestStablecoin', gov, [`KOLIS TEST USDC (${v.label}, sans valeur)`, 'tUSDC', v.decimals]);
    escrow = await deployEscrow(token, token2);
    base = await snapshot();
  });

  beforeEach(async () => {
    await revert(base);
    base = await snapshot();
  });

  describe(`${v.label} — dépôt et règlement normal`, () => {
    test('dépôt puis confirmation de réception : vendeur payé, frais au destinataire', async () => {
      const o = await makeOrder();
      const { events } = await depositOrder(o);
      assert.equal(events.find((e) => e.eventName === 'Deposited')?.eventName, 'Deposited');
      assert.equal(await bal(token, escrow), o.amount + o.fee, 'les fonds sont DANS le contrat');
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.Funded);
      await expectRevert(C, escrow, seller, 'confirmReceipt', [o.orderRef], 'NotBuyer');
      await send(C, escrow, buyer, 'confirmReceipt', [o.orderRef]);
      assert.equal(await bal(token, seller), o.amount);
      assert.equal(await bal(token, feeTo), o.fee);
      assert.equal(await bal(token, escrow), 0n);
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.Released);
      await expectRevert(C, escrow, buyer, 'confirmReceipt', [o.orderRef], 'WrongStatus');
    });

    test('jeton secondaire : accepté uniquement là où il est autorisé', async () => {
      const o = await makeOrder({ token: token2 });
      if (v.secondaryAllowed) {
        await depositOrder(o);
        assert.equal(await bal(token2, escrow), o.amount + o.fee);
      } else {
        await fund(token2, buyer, o.amount + o.fee);
        await send('KolisTestStablecoin', token2, buyer, 'approve', [escrow, o.amount + o.fee]);
        await expectRevert(C, escrow, buyer, 'deposit', [o, await sign(o)], 'TokenNotAllowed');
      }
    });

    test('jeton non autorisé rejeté', async () => {
      const rogue = await deploy('KolisTestStablecoin', gov, ['Jeton inconnu', 'BAD', v.decimals]);
      const o = await makeOrder({ token: rogue });
      await fund(rogue, buyer, o.amount + o.fee);
      await send('KolisTestStablecoin', rogue, buyer, 'approve', [escrow, o.amount + o.fee]);
      await expectRevert(C, escrow, buyer, 'deposit', [o, await sign(o)], 'TokenNotAllowed');
    });

    test('signature : signataire inconnu, montant modifié, vendeur substitué', async () => {
      const o = await makeOrder();
      await fund(token, buyer, units('100'));
      await send('KolisTestStablecoin', token, buyer, 'approve', [escrow, units('100')]);
      await expectRevert(C, escrow, buyer, 'deposit', [o, await sign(o, { by: otherSigner })], 'InvalidSignature');
      const sig = await sign(o);
      await expectRevert(C, escrow, buyer, 'deposit', [{ ...o, amount: o.amount - 1n }, sig], 'InvalidSignature');
      await expectRevert(C, escrow, buyer, 'deposit', [{ ...o, seller: outsider }, sig], 'InvalidSignature');
    });

    test('mauvais réseau ou mauvais contrat : signature refusée (anti-rejeu inter-chaînes)', async () => {
      const o = await makeOrder();
      await fund(token, buyer, o.amount + o.fee);
      await send('KolisTestStablecoin', token, buyer, 'approve', [escrow, o.amount + o.fee]);
      await expectRevert(C, escrow, buyer, 'deposit', [o, await sign(o, { chainId: 1n })], 'InvalidSignature');
      await expectRevert(C, escrow, buyer, 'deposit', [o, await sign(o, { contract: token })], 'InvalidSignature');
    });

    test('rejeu : une référence de commande ne peut être financée qu\'une fois', async () => {
      const o = await makeOrder();
      await depositOrder(o);
      await fund(token, buyer, o.amount + o.fee);
      await send('KolisTestStablecoin', token, buyer, 'approve', [escrow, o.amount + o.fee]);
      await expectRevert(C, escrow, buyer, 'deposit', [o, await sign(o)], 'AlreadyUsed');
    });

    test('contrôles du dépôt : expiration, déposant, frais plafonnés, protection, montant nul', async () => {
      await fund(token, buyer, units('1000'));
      await send('KolisTestStablecoin', token, buyer, 'approve', [escrow, units('1000')]);
      const expired = await makeOrder({ expiry: (await now()) - 1n });
      await expectRevert(C, escrow, buyer, 'deposit', [expired, await sign(expired)], 'OrderExpired');
      const o = await makeOrder();
      await expectRevert(C, escrow, outsider, 'deposit', [o, await sign(o)], 'NotBuyer');
      const greedy = await makeOrder({ amount: units('10'), fee: units('1.01') });
      await expectRevert(C, escrow, buyer, 'deposit', [greedy, await sign(greedy)], 'FeeTooHigh');
      const shortP = await makeOrder({ protectionSeconds: 3600n });
      await expectRevert(C, escrow, buyer, 'deposit', [shortP, await sign(shortP)], 'InvalidProtection');
      const zero = await makeOrder({ amount: 0n, fee: 0n });
      await expectRevert(C, escrow, buyer, 'deposit', [zero, await sign(zero)], 'InvalidAmount');
      const self = await makeOrder({ seller: buyer });
      await expectRevert(C, escrow, buyer, 'deposit', [self, await sign(self)], 'ZeroAddress');
    });

    test('allowance insuffisante : échec du transfert, aucun séquestre créé', async () => {
      const o = await makeOrder();
      await fund(token, buyer, o.amount + o.fee);
      await send('KolisTestStablecoin', token, buyer, 'approve', [escrow, o.amount]);
      await assert.rejects(send(C, escrow, buyer, 'deposit', [o, await sign(o)]));
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.None);
    });

    test('libération automatique après la période de protection (pas avant)', async () => {
      const o = await makeOrder();
      await depositOrder(o);
      await expectRevert(C, escrow, outsider, 'releaseAfterTimeout', [o.orderRef], 'TooEarly');
      await increaseTime(PROTECTION);
      await send(C, escrow, outsider, 'releaseAfterTimeout', [o.orderRef]);
      assert.equal(await bal(token, seller), o.amount);
      assert.equal(await bal(token, feeTo), o.fee);
    });

    test('remboursement volontaire par le vendeur (frais restitués)', async () => {
      const o = await makeOrder();
      await depositOrder(o);
      await expectRevert(C, escrow, buyer, 'refundBySeller', [o.orderRef], 'NotParty');
      await send(C, escrow, seller, 'refundBySeller', [o.orderRef]);
      assert.equal(await bal(token, buyer), o.amount + o.fee);
      assert.equal(await bal(token, feeTo), 0n);
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.Refunded);
    });

    test('le contrat refuse la monnaie native', async () => {
      await assert.rejects(wallet(buyer).sendTransaction({ to: escrow, value: 1n }));
    });
  });

  describe(`${v.label} — litiges et arbitrage multi-signatures`, () => {
    async function disputed() {
      const o = await makeOrder();
      await depositOrder(o);
      await send(C, escrow, buyer, 'openDispute', [o.orderRef, ref('preuves')]);
      return o;
    }

    test('litige : fonds bloqués dans le contrat d\'origine', async () => {
      const o = await disputed();
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.Disputed);
      assert.equal(await bal(token, escrow), o.amount + o.fee);
      await expectRevert(C, escrow, buyer, 'confirmReceipt', [o.orderRef], 'WrongStatus');
      await increaseTime(PROTECTION);
      await expectRevert(C, escrow, outsider, 'releaseAfterTimeout', [o.orderRef], 'WrongStatus');
      await expectRevert(C, escrow, outsider, 'openDispute', [o.orderRef, ref('x')], 'WrongStatus');
    });

    test('ouverture : parties uniquement ; l\'acheteur avant la fin de la protection', async () => {
      const o = await makeOrder();
      await depositOrder(o);
      await expectRevert(C, escrow, outsider, 'openDispute', [o.orderRef, ref('x')], 'NotParty');
      await increaseTime(PROTECTION);
      await expectRevert(C, escrow, buyer, 'openDispute', [o.orderRef, ref('x')], 'TooLate');
    });

    test('un arbitre seul ne peut pas décider ; votes divergents non cumulés', async () => {
      const o = await disputed();
      await expectRevert(C, escrow, outsider, 'approveRuling', [o.orderRef, 10000, ref('motif')], 'NotArbitrator');
      await send(C, escrow, arb1, 'approveRuling', [o.orderRef, 10000, ref('motif')]);
      await expectRevert(C, escrow, arb1, 'approveRuling', [o.orderRef, 10000, ref('motif')], 'AlreadyApproved');
      await send(C, escrow, arb2, 'approveRuling', [o.orderRef, 0, ref('motif')]);
      assert.equal((await escrowOf(o.orderRef)).rulingFinalAt, 0n, 'aucune décision : votes différents');
      await expectRevert(C, escrow, arb1, 'approveRuling', [o.orderRef, 10001, ref('motif')], 'InvalidBps');
      await expectRevert(C, escrow, arb1, 'executeRuling', [o.orderRef], 'NoRuling');
    });

    test('décision partagée (quorum 2) : délai d\'appel puis exécution, frais au vendeur bénéficiaire', async () => {
      const o = await disputed();
      await send(C, escrow, arb1, 'approveRuling', [o.orderRef, 4000, ref('40/60')]);
      const { events } = await send(C, escrow, arb2, 'approveRuling', [o.orderRef, 4000, ref('40/60')]);
      assert.ok(events.some((e) => e.eventName === 'RulingProposed'));
      await expectRevert(C, escrow, arb3, 'approveRuling', [o.orderRef, 4000, ref('40/60')], 'RulingPending');
      await expectRevert(C, escrow, outsider, 'executeRuling', [o.orderRef], 'TooEarly');
      await increaseTime(APPEAL_WINDOW);
      await send(C, escrow, outsider, 'executeRuling', [o.orderRef]);
      const toBuyer = (o.amount * 4000n) / 10000n;
      assert.equal(await bal(token, buyer), toBuyer);
      assert.equal(await bal(token, seller), o.amount - toBuyer);
      assert.equal(await bal(token, feeTo), o.fee);
      assert.equal(await bal(token, escrow), 0n);
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.Split);
      await expectRevert(C, escrow, outsider, 'executeRuling', [o.orderRef], 'WrongStatus');
    });

    test('remboursement intégral décidé : frais restitués à l\'acheteur', async () => {
      const o = await disputed();
      await send(C, escrow, arb1, 'approveRuling', [o.orderRef, 10000, ref('non livré')]);
      await send(C, escrow, arb3, 'approveRuling', [o.orderRef, 10000, ref('non livré')]);
      await increaseTime(APPEAL_WINDOW);
      await send(C, escrow, outsider, 'executeRuling', [o.orderRef]);
      assert.equal(await bal(token, buyer), o.amount + o.fee);
      assert.equal(await bal(token, feeTo), 0n);
      assert.equal((await escrowOf(o.orderRef)).status, STATUS.Refunded);
    });

    test('appel : une fois par partie, quorum relevé (3), puis décision définitive', async () => {
      const o = await disputed();
      await send(C, escrow, arb1, 'approveRuling', [o.orderRef, 0, ref('livré')]);
      await send(C, escrow, arb2, 'approveRuling', [o.orderRef, 0, ref('livré')]);
      await expectRevert(C, escrow, outsider, 'appeal', [o.orderRef], 'NotParty');
      await send(C, escrow, buyer, 'appeal', [o.orderRef]);
      assert.equal((await escrowOf(o.orderRef)).round, 2);
      assert.equal(await read<bigint>(C, escrow, 'requiredApprovals', [o.orderRef]), 3n);
      await send(C, escrow, arb1, 'approveRuling', [o.orderRef, 0, ref('livré, confirmé')]);
      await send(C, escrow, arb2, 'approveRuling', [o.orderRef, 0, ref('livré, confirmé')]);
      assert.equal((await escrowOf(o.orderRef)).rulingFinalAt, 0n, '2 voix ne suffisent plus en appel');
      await send(C, escrow, arb3, 'approveRuling', [o.orderRef, 0, ref('livré, confirmé')]);
      await expectRevert(C, escrow, buyer, 'appeal', [o.orderRef], 'AlreadyAppealed');
      await increaseTime(APPEAL_WINDOW);
      await expectRevert(C, escrow, seller, 'appeal', [o.orderRef], 'TooLate');
      await send(C, escrow, outsider, 'executeRuling', [o.orderRef]);
      assert.equal(await bal(token, seller), o.amount);
      assert.equal(await bal(token, feeTo), o.fee);
    });

    test('sans décision dans le délai d\'arbitrage : remboursement de l\'acheteur', async () => {
      const o = await disputed();
      await expectRevert(C, escrow, outsider, 'refundOnDisputeTimeout', [o.orderRef], 'TooEarly');
      await increaseTime(DISPUTE_WINDOW);
      await expectRevert(C, escrow, arb1, 'approveRuling', [o.orderRef, 0, ref('trop tard')], 'TooLate');
      await send(C, escrow, outsider, 'refundOnDisputeTimeout', [o.orderRef]);
      assert.equal(await bal(token, buyer), o.amount + o.fee);
    });

    test('le vendeur peut rembourser pendant un litige', async () => {
      const o = await disputed();
      await send(C, escrow, seller, 'refundBySeller', [o.orderRef]);
      assert.equal(await bal(token, buyer), o.amount + o.fee);
    });

    test('un arbitre partie à la transaction ne peut pas voter', async () => {
      const o = await makeOrder({ buyer: arb1 });
      await depositOrder(o);
      await send(C, escrow, arb1, 'openDispute', [o.orderRef, ref('x')]);
      await expectRevert(C, escrow, arb1, 'approveRuling', [o.orderRef, 10000, ref('moi')], 'ArbitratorIsParty');
    });
  });

  describe(`${v.label} — gouvernance limitée et absence de retrait arbitraire`, () => {
    test('aucune fonction de retrait dans l\'ABI', () => {
      const names = artifact(C).abi.filter((x) => x.type === 'function').map((x) => (x as { name: string }).name.toLowerCase());
      for (const forbidden of ['withdraw', 'sweep', 'rescue', 'emergencywithdraw', 'drain', 'transferfunds', 'recover']) {
        assert.ok(!names.some((n) => n.includes(forbidden)), `fonction interdite : ${forbidden}`);
      }
    });

    test('la pause ne bloque que les nouveaux dépôts', async () => {
      const o = await makeOrder();
      await depositOrder(o);
      await expectRevert(C, escrow, outsider, 'setDepositsPaused', [true], 'NotGovernance');
      await send(C, escrow, gov, 'setDepositsPaused', [true]);
      const o2 = await makeOrder();
      await fund(token, buyer, o2.amount + o2.fee);
      await send('KolisTestStablecoin', token, buyer, 'approve', [escrow, o2.amount + o2.fee]);
      await expectRevert(C, escrow, buyer, 'deposit', [o2, await sign(o2)], 'DepositsArePaused');
      await send(C, escrow, buyer, 'confirmReceipt', [o.orderRef]);
      assert.equal(await bal(token, seller), o.amount);
    });

    test('opérations sous délai (timelock) et règles de quorum', async () => {
      const abi = artifact(C).abi;
      const add = encodeFunctionData({ abi, functionName: 'addArbitrator', args: [outsider] });
      await expectRevert(C, escrow, outsider, 'schedule', [add], 'NotGovernance');
      await expectRevert(C, escrow, gov, 'addArbitrator', [outsider], 'NotScheduled');
      await expectRevert(C, escrow, gov, 'schedule', ['0xdeadbeef'], 'UnknownOperation');
      await send(C, escrow, gov, 'schedule', [add]);
      await expectRevert(C, escrow, gov, 'execute', [add], 'TooEarly');
      await increaseTime(TIMELOCK);
      await send(C, escrow, gov, 'execute', [add]);
      assert.equal(await read<boolean>(C, escrow, 'isArbitrator', [outsider]), true);
      assert.equal(await read<bigint>(C, escrow, 'arbitratorCount'), 4n);
      // Quorum inférieur à 2 interdit.
      const weak = encodeFunctionData({ abi, functionName: 'setQuorums', args: [1n, 2n] });
      await send(C, escrow, gov, 'schedule', [weak]);
      await increaseTime(TIMELOCK);
      await expectRevert(C, escrow, gov, 'execute', [weak], 'InvalidQuorum');
      // Retirer des arbitres sous le quorum d'appel est interdit.
      const rm = (a: Address) => encodeFunctionData({ abi, functionName: 'removeArbitrator', args: [a] });
      await send(C, escrow, gov, 'schedule', [rm(arb1)]);
      await send(C, escrow, gov, 'schedule', [rm(arb2)]);
      await increaseTime(TIMELOCK);
      await send(C, escrow, gov, 'execute', [rm(arb1)]);
      await expectRevert(C, escrow, gov, 'execute', [rm(arb2)], 'InvalidQuorum');
      // Annulation.
      const sig = encodeFunctionData({ abi, functionName: 'setOrderSigner', args: [otherSigner.address] });
      const { events } = await send(C, escrow, gov, 'schedule', [sig]);
      const opId = (events.find((e) => e.eventName === 'OperationScheduled')!.args as unknown as { opId: Hex }).opId;
      await send(C, escrow, gov, 'cancel', [opId]);
      await increaseTime(TIMELOCK);
      await expectRevert(C, escrow, gov, 'execute', [sig], 'NotScheduled');
    });

    test('changement du destinataire des frais : sans effet sur les séquestres existants', async () => {
      const o = await makeOrder();
      await depositOrder(o);
      const abi = artifact(C).abi;
      const op = encodeFunctionData({ abi, functionName: 'setFeeRecipient', args: [outsider] });
      await send(C, escrow, gov, 'schedule', [op]);
      await increaseTime(TIMELOCK);
      await send(C, escrow, gov, 'execute', [op]);
      await send(C, escrow, buyer, 'confirmReceipt', [o.orderRef]);
      assert.equal(await bal(token, feeTo), o.fee);
      assert.equal(await bal(token, outsider), 0n);
    });

    test('constructeur : configurations dangereuses refusées', async () => {
      const a = artifact(C);
      const tryDeploy = (args: unknown[]) => wallet(gov).deployContract({ abi: a.abi, bytecode: a.bytecode, args }).then((h) => publicClient.waitForTransactionReceipt({ hash: h })).then((r) => assert.notEqual(r.status, 'success'));
      const common = (q: bigint, aq: bigint, arbs: Address[], tl = TIMELOCK) => [...v.networkArgs(token, token2), gov, signer.address, feeTo, arbs, q, aq, tl, DISPUTE_WINDOW, APPEAL_WINDOW];
      await assert.rejects(tryDeploy(common(1n, 2n, [arb1, arb2])));
      await assert.rejects(tryDeploy(common(2n, 3n, [arb1, arb2])));
      await assert.rejects(tryDeploy(common(2n, 3n, [arb1, arb2, arb3], 60n)));
      await assert.rejects(tryDeploy([...v.networkArgs(zeroAddress, token2), gov, signer.address, feeTo, [arb1, arb2, arb3], 2n, 3n, TIMELOCK, DISPUTE_WINDOW, APPEAL_WINDOW]));
    });
  });

  describe(`${v.label} — jetons hostiles ou non standard`, () => {
    test('jeton à frais de transfert : dépôt rejeté (contrôle de solde)', async () => {
      const fot = await deploy('MockFeeOnTransferToken', gov);
      const e2 = await deployEscrow(fot, token2);
      const o = await makeOrder({ token: fot });
      await fund(fot, buyer, o.amount + o.fee, 'MockFeeOnTransferToken');
      await send('MockFeeOnTransferToken', fot, buyer, 'approve', [e2, o.amount + o.fee]);
      await expectRevert(C, e2, buyer, 'deposit', [o, await sign(o, { contract: e2 })], 'BalanceMismatch');
    });

    test('jeton qui renvoie false sans transférer : dépôt rejeté', async () => {
      const bad = await deploy('MockFalseToken', gov);
      const e2 = await deployEscrow(bad, token2);
      const o = await makeOrder({ token: bad });
      await expectRevert(C, e2, buyer, 'deposit', [o, await sign(o, { contract: e2 })], v.contract === 'KolisEscrowBSC' ? 'TransferFailed' : 'BalanceMismatch');
    });

    test('ré-entrance pendant la libération : bloquée', async () => {
      const re = await deploy('MockReentrantToken', gov);
      const e2 = await deployEscrow(re, token2);
      const o = await makeOrder({ token: re });
      await depositOrder(o, { escrowAddr: e2, tokenArtifact: 'MockReentrantToken' });
      await send('MockReentrantToken', re, gov, 'arm', [e2, o.orderRef]);
      await send(C, e2, buyer, 'confirmReceipt', [o.orderRef]);
      assert.equal(await read<boolean>('MockReentrantToken', re, 'lastReentryBlocked'), true);
      assert.equal(await bal(re, seller, 'MockReentrantToken'), o.amount, 'payé une seule fois');
      assert.equal(await bal(re, e2, 'MockReentrantToken'), 0n);
    });
  });
}
