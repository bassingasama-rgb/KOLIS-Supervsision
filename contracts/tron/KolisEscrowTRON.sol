// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title KolisEscrowTRON — séquestre non-custodial KOLIS-BF sur TRON.
 *
 * Token accepté : UNIQUEMENT USDT TRC20 (adresse immuable fixée au déploiement).
 * Aucun autre token, aucun TRX natif.
 *
 * Contrat INDÉPENDANT du séquestre BNB Smart Chain (aucun code, aucune adresse,
 * aucune configuration partagés). Particularités TRON :
 *  - l'USDT TRC20 officiel ne renvoie pas `true` de façon fiable sur `transfer` :
 *    la réussite est établie par la variation EXACTE des soldes, jamais par la
 *    valeur de retour ;
 *  - l'identifiant de chaîne du domaine de signature est fourni au déploiement
 *    (`domainChainId`) ;
 *  - à compiler sans PUSH0 (evmVersion « paris ») ou avec le compilateur TRON.
 *
 * Principes (cf. docs/BLOCKCHAIN.md) :
 *  - Les fonds restent dans CE contrat du dépôt jusqu'au règlement. Un litige les
 *    bloque sur place ; ils ne sont jamais déplacés vers un autre contrat.
 *  - Aucune fonction de retrait arbitraire : ni la gouvernance, ni le backend, ni un
 *    arbitre ne peuvent envoyer les fonds ailleurs qu'à l'acheteur, au vendeur
 *    enregistré dans le séquestre ou (frais uniquement) au destinataire des frais
 *    figé au moment du dépôt.
 *  - Arbitrage multi-signatures : une décision exige `quorum` approbations
 *    identiques d'arbitres distincts (≥ 2), suivie d'un délai d'appel ; un appel
 *    relève le quorum requis. Un arbitre ne peut pas être partie au litige.
 *  - Le contrat ne vérifie PAS la réalité d'une livraison : les décisions de litige
 *    reposent sur un examen humain des preuves, hors chaîne, dont l'empreinte
 *    (`rulingHash`) est enregistrée.
 *  - La gouvernance ne peut que suspendre les NOUVEAUX dépôts (immédiat) et
 *    modifier, avec un délai (timelock), la liste des arbitres, les quorums, le
 *    signataire des commandes et le destinataire des frais des futurs dépôts.
 */

interface IERC20Minimal {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract KolisEscrowTRON {
    /* ------------------------------------------------------------- Constantes */

    uint256 public constant MAX_FEE_BPS = 1_000; // frais ≤ 10 % du prix
    uint256 public constant BPS = 10_000;
    uint256 public constant MIN_QUORUM = 2;
    uint256 public constant MIN_TIMELOCK = 1 days;
    uint64 public constant MIN_PROTECTION = 1 days;
    uint64 public constant MAX_PROTECTION = 90 days;

    bytes32 public constant ORDER_TYPEHASH = keccak256(
        "Order(bytes32 orderRef,address buyer,address seller,address token,uint256 amount,uint256 fee,uint64 protectionSeconds,uint64 expiry)"
    );
    bytes32 private constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    /* ------------------------------------------------------------ Immuables */

    address public immutable usdt;
    uint256 public immutable domainChainId;
    uint256 public immutable timelockDelay;
    uint64 public immutable disputeWindow; // délai maximal d'arbitrage avant remboursement par défaut
    uint64 public immutable appealWindow; // délai pendant lequel une décision peut être contestée
    bytes32 public immutable DOMAIN_SEPARATOR;

    /* ---------------------------------------------------------- Gouvernance */

    address public governance;
    address public orderSigner;
    address public feeRecipient;
    bool public depositsPaused;
    uint256 public quorum;
    uint256 public appealQuorum;
    uint256 public arbitratorCount;
    mapping(address => bool) public isArbitrator;
    mapping(bytes32 => uint256) public scheduledAt; // opId => instant d'exécution possible

    /* -------------------------------------------------------------- Séquestres */

    enum Status {
        None,
        Funded,
        Disputed,
        Released,
        Refunded,
        Split
    }

    struct Escrow {
        address buyer;
        address seller;
        address token;
        address feeRecipient;
        uint256 amount;
        uint256 fee;
        uint64 fundedAt;
        uint64 releaseAfter;
        Status status;
        bool buyerAppealed;
        bool sellerAppealed;
        uint8 round;
        uint64 disputeDeadline;
        uint64 rulingFinalAt; // 0 = aucune décision en attente
        uint16 rulingBuyerBps;
        bytes32 rulingHash;
    }

    mapping(bytes32 => Escrow) private _escrows;
    // clé de proposition => nombre d'approbations ; (clé, arbitre) => a approuvé
    mapping(bytes32 => uint256) public approvals;
    mapping(bytes32 => mapping(address => bool)) public approvedBy;

    uint256 private _lock = 1;

    /* -------------------------------------------------------------- Événements */

    event Deposited(bytes32 indexed orderRef, address indexed buyer, address indexed seller, address token, uint256 amount, uint256 fee, uint64 releaseAfter);
    event Released(bytes32 indexed orderRef, address indexed seller, uint256 amount, uint256 fee, bool byBuyer);
    event Refunded(bytes32 indexed orderRef, address indexed buyer, uint256 total, bool bySeller);
    event DisputeOpened(bytes32 indexed orderRef, address indexed by, bytes32 evidenceHash, uint64 deadline);
    event RulingApproved(bytes32 indexed orderRef, address indexed arbitrator, uint8 round, uint16 buyerBps, bytes32 rulingHash, uint256 approvals);
    event RulingProposed(bytes32 indexed orderRef, uint8 round, uint16 buyerBps, bytes32 rulingHash, uint64 finalAt);
    event Appealed(bytes32 indexed orderRef, address indexed by, uint8 newRound, uint64 newDeadline);
    event RulingExecuted(bytes32 indexed orderRef, uint16 buyerBps, uint256 toBuyer, uint256 toSeller, uint256 feePaid, bytes32 rulingHash);
    event DisputeTimedOut(bytes32 indexed orderRef, uint256 refunded);
    event DepositsPaused(bool paused);
    event OperationScheduled(bytes32 indexed opId, bytes data, uint256 executableAt);
    event OperationCancelled(bytes32 indexed opId);
    event OperationExecuted(bytes32 indexed opId, bytes data);
    event ArbitratorUpdated(address indexed arbitrator, bool active);
    event QuorumUpdated(uint256 quorum, uint256 appealQuorum);
    event OrderSignerUpdated(address signer);
    event FeeRecipientUpdated(address recipient);
    event GovernanceTransferred(address governance);

    /* ----------------------------------------------------------------- Erreurs */

    error Reentrancy();
    error NotGovernance();
    error ZeroAddress();
    error TokenNotAllowed();
    error DepositsArePaused();
    error OrderExpired();
    error InvalidSignature();
    error AlreadyUsed();
    error InvalidAmount();
    error FeeTooHigh();
    error InvalidProtection();
    error NotBuyer();
    error NotParty();
    error WrongStatus();
    error TooEarly();
    error TooLate();
    error NotArbitrator();
    error ArbitratorIsParty();
    error AlreadyApproved();
    error InvalidBps();
    error RulingPending();
    error NoRuling();
    error AlreadyAppealed();
    error InvalidQuorum();
    error TransferFailed();
    error BalanceMismatch();
    error NotScheduled();
    error UnknownOperation();

    /* ------------------------------------------------------------- Modificateurs */

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyGovernance() {
        if (msg.sender != governance) revert NotGovernance();
        _;
    }

    /* ------------------------------------------------------------- Construction */

    constructor(
        address usdt_,
        uint256 domainChainId_,
        address governance_,
        address orderSigner_,
        address feeRecipient_,
        address[] memory arbitrators_,
        uint256 quorum_,
        uint256 appealQuorum_,
        uint256 timelockDelay_,
        uint64 disputeWindow_,
        uint64 appealWindow_
    ) {
        if (usdt_ == address(0)) revert TokenNotAllowed();
        if (governance_ == address(0) || orderSigner_ == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
        if (timelockDelay_ < MIN_TIMELOCK) revert InvalidQuorum();
        if (disputeWindow_ < 1 days || appealWindow_ < 1 hours || appealWindow_ >= disputeWindow_) revert InvalidProtection();
        usdt = usdt_;
        domainChainId = domainChainId_;
        governance = governance_;
        orderSigner = orderSigner_;
        feeRecipient = feeRecipient_;
        timelockDelay = timelockDelay_;
        disputeWindow = disputeWindow_;
        appealWindow = appealWindow_;
        for (uint256 i = 0; i < arbitrators_.length; i++) {
            address a = arbitrators_[i];
            if (a == address(0)) revert ZeroAddress();
            if (!isArbitrator[a]) {
                isArbitrator[a] = true;
                arbitratorCount++;
                emit ArbitratorUpdated(a, true);
            }
        }
        _checkQuorum(quorum_, appealQuorum_, arbitratorCount);
        quorum = quorum_;
        appealQuorum = appealQuorum_;
        DOMAIN_SEPARATOR = keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("KolisEscrowTRON"), keccak256("1"), domainChainId_, address(this)));
    }

    /* ------------------------------------------------------------------ Lecture */

    function getEscrow(bytes32 orderRef) external view returns (Escrow memory) {
        return _escrows[orderRef];
    }

    function isAllowedToken(address token) public view returns (bool) {
        return token == usdt;
    }

    struct Order {
        bytes32 orderRef;
        address buyer;
        address seller;
        address token;
        uint256 amount;
        uint256 fee;
        uint64 protectionSeconds;
        uint64 expiry;
    }

    function orderDigest(Order calldata o) public view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(ORDER_TYPEHASH, o.orderRef, o.buyer, o.seller, o.token, o.amount, o.fee, o.protectionSeconds, o.expiry));
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    /* ----------------------------------------------------------------- Dépôt */

    /**
     * Dépôt par l'acheteur (qui doit avoir approuvé EXACTEMENT amount + fee).
     * La commande est autorisée par une signature du service KOLIS : elle fige le
     * vendeur (adresse de réception enregistrée), le montant, les frais et le token.
     */
    function deposit(Order calldata o, bytes calldata signature) external nonReentrant {
        if (depositsPaused) revert DepositsArePaused();
        if (msg.sender != o.buyer) revert NotBuyer();
        if (!isAllowedToken(o.token)) revert TokenNotAllowed();
        if (block.timestamp > o.expiry) revert OrderExpired();
        if (o.seller == address(0) || o.seller == o.buyer) revert ZeroAddress();
        if (o.amount == 0) revert InvalidAmount();
        if (o.fee * BPS > o.amount * MAX_FEE_BPS) revert FeeTooHigh();
        if (o.protectionSeconds < MIN_PROTECTION || o.protectionSeconds > MAX_PROTECTION) revert InvalidProtection();
        if (_escrows[o.orderRef].status != Status.None) revert AlreadyUsed();
        if (_recover(orderDigest(o), signature) != orderSigner) revert InvalidSignature();

        uint64 nowTs = uint64(block.timestamp);
        Escrow storage e = _escrows[o.orderRef];
        e.buyer = o.buyer;
        e.seller = o.seller;
        e.token = o.token;
        e.feeRecipient = feeRecipient;
        e.amount = o.amount;
        e.fee = o.fee;
        e.fundedAt = nowTs;
        e.releaseAfter = nowTs + o.protectionSeconds;
        e.status = Status.Funded;

        uint256 total = o.amount + o.fee;
        uint256 before = IERC20Minimal(o.token).balanceOf(address(this));
        _safeTransferFrom(o.token, o.buyer, address(this), total);
        // Rejette les tokens à frais de transfert ou au comportement non standard.
        if (IERC20Minimal(o.token).balanceOf(address(this)) - before != total) revert BalanceMismatch();

        emit Deposited(o.orderRef, o.buyer, o.seller, o.token, o.amount, o.fee, e.releaseAfter);
    }

    /* --------------------------------------------------------- Règlement normal */

    /// L'acheteur confirme la réception : libération immédiate au vendeur.
    function confirmReceipt(bytes32 orderRef) external nonReentrant {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Funded) revert WrongStatus();
        if (msg.sender != e.buyer) revert NotBuyer();
        _release(orderRef, e, true);
    }

    /// Après la période de protection sans litige, n'importe qui peut déclencher la libération.
    function releaseAfterTimeout(bytes32 orderRef) external nonReentrant {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Funded) revert WrongStatus();
        if (block.timestamp < e.releaseAfter) revert TooEarly();
        _release(orderRef, e, false);
    }

    /// Le vendeur rembourse volontairement l'acheteur (frais compris).
    function refundBySeller(bytes32 orderRef) external nonReentrant {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Funded && e.status != Status.Disputed) revert WrongStatus();
        if (msg.sender != e.seller) revert NotParty();
        uint256 total = e.amount + e.fee;
        e.status = Status.Refunded;
        e.rulingFinalAt = 0;
        _safeTransfer(e.token, e.buyer, total);
        emit Refunded(orderRef, e.buyer, total, true);
    }

    /* ----------------------------------------------------------------- Litiges */

    /// Ouverture d'un litige par l'acheteur (avant la fin de la protection) ou le vendeur.
    function openDispute(bytes32 orderRef, bytes32 evidenceHash) external {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Funded) revert WrongStatus();
        if (msg.sender != e.buyer && msg.sender != e.seller) revert NotParty();
        if (msg.sender == e.buyer && block.timestamp >= e.releaseAfter) revert TooLate();
        e.status = Status.Disputed;
        e.round = 1;
        e.disputeDeadline = uint64(block.timestamp) + disputeWindow;
        emit DisputeOpened(orderRef, msg.sender, evidenceHash, e.disputeDeadline);
    }

    function requiredApprovals(bytes32 orderRef) public view returns (uint256) {
        return _escrows[orderRef].round > 1 ? appealQuorum : quorum;
    }

    /**
     * Approbation d'une décision par un arbitre. La décision n'est retenue que
     * lorsque `requiredApprovals` arbitres distincts ont approuvé EXACTEMENT la même
     * répartition (buyerBps) et la même empreinte de motivation (rulingHash).
     */
    function approveRuling(bytes32 orderRef, uint16 buyerBps, bytes32 rulingHash) external {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Disputed) revert WrongStatus();
        if (!isArbitrator[msg.sender]) revert NotArbitrator();
        if (msg.sender == e.buyer || msg.sender == e.seller) revert ArbitratorIsParty();
        if (buyerBps > BPS) revert InvalidBps();
        if (e.rulingFinalAt != 0) revert RulingPending();
        if (block.timestamp >= e.disputeDeadline) revert TooLate();
        bytes32 key = keccak256(abi.encode(orderRef, e.round, buyerBps, rulingHash));
        if (approvedBy[key][msg.sender]) revert AlreadyApproved();
        approvedBy[key][msg.sender] = true;
        uint256 count = ++approvals[key];
        emit RulingApproved(orderRef, msg.sender, e.round, buyerBps, rulingHash, count);
        if (count >= requiredApprovals(orderRef)) {
            e.rulingBuyerBps = buyerBps;
            e.rulingHash = rulingHash;
            e.rulingFinalAt = uint64(block.timestamp) + appealWindow;
            emit RulingProposed(orderRef, e.round, buyerBps, rulingHash, e.rulingFinalAt);
        }
    }

    /// Contestation d'une décision pendant le délai d'appel (une fois par partie).
    function appeal(bytes32 orderRef) external {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Disputed) revert WrongStatus();
        if (e.rulingFinalAt == 0) revert NoRuling();
        if (block.timestamp >= e.rulingFinalAt) revert TooLate();
        if (msg.sender == e.buyer) {
            if (e.buyerAppealed) revert AlreadyAppealed();
            e.buyerAppealed = true;
        } else if (msg.sender == e.seller) {
            if (e.sellerAppealed) revert AlreadyAppealed();
            e.sellerAppealed = true;
        } else {
            revert NotParty();
        }
        e.round += 1;
        e.rulingFinalAt = 0;
        e.rulingBuyerBps = 0;
        e.rulingHash = bytes32(0);
        e.disputeDeadline = uint64(block.timestamp) + disputeWindow;
        emit Appealed(orderRef, msg.sender, e.round, e.disputeDeadline);
    }

    /// Exécution d'une décision devenue définitive (délai d'appel écoulé) — appel libre.
    function executeRuling(bytes32 orderRef) external nonReentrant {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Disputed) revert WrongStatus();
        if (e.rulingFinalAt == 0) revert NoRuling();
        if (block.timestamp < e.rulingFinalAt) revert TooEarly();
        uint256 toBuyer = (e.amount * e.rulingBuyerBps) / BPS;
        uint256 toSeller = e.amount - toBuyer;
        uint256 feePaid = 0;
        // Frais conservés seulement si le vendeur reçoit une part ; sinon restitués à l'acheteur.
        if (toSeller > 0) feePaid = e.fee;
        else toBuyer += e.fee;
        e.status = toSeller == 0 ? Status.Refunded : (toBuyer == 0 ? Status.Released : Status.Split);
        if (toBuyer > 0) _safeTransfer(e.token, e.buyer, toBuyer);
        if (toSeller > 0) _safeTransfer(e.token, e.seller, toSeller);
        if (feePaid > 0) _safeTransfer(e.token, e.feeRecipient, feePaid);
        emit RulingExecuted(orderRef, e.rulingBuyerBps, toBuyer, toSeller, feePaid, e.rulingHash);
    }

    /// Sans décision dans le délai d'arbitrage : remboursement intégral de l'acheteur.
    function refundOnDisputeTimeout(bytes32 orderRef) external nonReentrant {
        Escrow storage e = _escrows[orderRef];
        if (e.status != Status.Disputed) revert WrongStatus();
        if (e.rulingFinalAt != 0) revert RulingPending();
        if (block.timestamp < e.disputeDeadline) revert TooEarly();
        uint256 total = e.amount + e.fee;
        e.status = Status.Refunded;
        _safeTransfer(e.token, e.buyer, total);
        emit DisputeTimedOut(orderRef, total);
        emit Refunded(orderRef, e.buyer, total, false);
    }

    /* ------------------------------------------------------------ Gouvernance */

    /// Suspension/reprise des NOUVEAUX dépôts uniquement. Les séquestres en cours ne sont jamais bloqués.
    function setDepositsPaused(bool paused) external onlyGovernance {
        depositsPaused = paused;
        emit DepositsPaused(paused);
    }

    /**
     * Opérations soumises à délai. `data` = abi.encodeWithSelector(<fonction>, args)
     * parmi : addArbitrator(address), removeArbitrator(address),
     * setQuorums(uint256,uint256), setOrderSigner(address), setFeeRecipient(address),
     * transferGovernance(address). Aucune opération ne touche aux fonds.
     */
    function schedule(bytes calldata data) external onlyGovernance returns (bytes32 opId) {
        _assertKnownOperation(data);
        opId = keccak256(data);
        if (scheduledAt[opId] != 0) revert AlreadyUsed();
        scheduledAt[opId] = block.timestamp + timelockDelay;
        emit OperationScheduled(opId, data, scheduledAt[opId]);
    }

    function cancel(bytes32 opId) external onlyGovernance {
        if (scheduledAt[opId] == 0) revert NotScheduled();
        delete scheduledAt[opId];
        emit OperationCancelled(opId);
    }

    function execute(bytes calldata data) external onlyGovernance {
        bytes32 opId = keccak256(data);
        uint256 at = scheduledAt[opId];
        if (at == 0) revert NotScheduled();
        if (block.timestamp < at) revert TooEarly();
        delete scheduledAt[opId];
        bytes4 sel = bytes4(data[:4]);
        bytes calldata args = data[4:];
        if (sel == this.addArbitrator.selector) {
            address a = abi.decode(args, (address));
            if (a == address(0)) revert ZeroAddress();
            if (!isArbitrator[a]) {
                isArbitrator[a] = true;
                arbitratorCount++;
                emit ArbitratorUpdated(a, true);
            }
        } else if (sel == this.removeArbitrator.selector) {
            address a = abi.decode(args, (address));
            if (isArbitrator[a]) {
                _checkQuorum(quorum, appealQuorum, arbitratorCount - 1);
                isArbitrator[a] = false;
                arbitratorCount--;
                emit ArbitratorUpdated(a, false);
            }
        } else if (sel == this.setQuorums.selector) {
            (uint256 q, uint256 aq) = abi.decode(args, (uint256, uint256));
            _checkQuorum(q, aq, arbitratorCount);
            quorum = q;
            appealQuorum = aq;
            emit QuorumUpdated(q, aq);
        } else if (sel == this.setOrderSigner.selector) {
            address s = abi.decode(args, (address));
            if (s == address(0)) revert ZeroAddress();
            orderSigner = s;
            emit OrderSignerUpdated(s);
        } else if (sel == this.setFeeRecipient.selector) {
            address r = abi.decode(args, (address));
            if (r == address(0)) revert ZeroAddress();
            feeRecipient = r; // s'applique aux dépôts FUTURS uniquement
            emit FeeRecipientUpdated(r);
        } else if (sel == this.transferGovernance.selector) {
            address g = abi.decode(args, (address));
            if (g == address(0)) revert ZeroAddress();
            governance = g;
            emit GovernanceTransferred(g);
        } else {
            revert UnknownOperation();
        }
        emit OperationExecuted(opId, data);
    }

    // Sélecteurs d'opérations (non appelables directement : passer par schedule/execute).
    function addArbitrator(address) external pure {
        revert NotScheduled();
    }

    function removeArbitrator(address) external pure {
        revert NotScheduled();
    }

    function setQuorums(uint256, uint256) external pure {
        revert NotScheduled();
    }

    function setOrderSigner(address) external pure {
        revert NotScheduled();
    }

    function setFeeRecipient(address) external pure {
        revert NotScheduled();
    }

    function transferGovernance(address) external pure {
        revert NotScheduled();
    }

    /* --------------------------------------------------------------- Interne */

    function _release(bytes32 orderRef, Escrow storage e, bool byBuyer) private {
        e.status = Status.Released;
        _safeTransfer(e.token, e.seller, e.amount);
        if (e.fee > 0) _safeTransfer(e.token, e.feeRecipient, e.fee);
        emit Released(orderRef, e.seller, e.amount, e.fee, byBuyer);
    }

    function _checkQuorum(uint256 q, uint256 aq, uint256 count) private pure {
        if (q < MIN_QUORUM || aq <= q || aq > count) revert InvalidQuorum();
    }

    function _assertKnownOperation(bytes calldata data) private pure {
        if (data.length < 4) revert UnknownOperation();
        bytes4 sel = bytes4(data[:4]);
        if (
            sel != this.addArbitrator.selector &&
            sel != this.removeArbitrator.selector &&
            sel != this.setQuorums.selector &&
            sel != this.setOrderSigner.selector &&
            sel != this.setFeeRecipient.selector &&
            sel != this.transferGovernance.selector
        ) revert UnknownOperation();
    }

    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address) {
        if (sig.length != 65) revert InvalidSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        // Rejette les signatures malléables (s dans la moitié haute).
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0 || (v != 27 && v != 28)) revert InvalidSignature();
        address signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert InvalidSignature();
        return signer;
    }

    /**
     * Transfert sortant : la valeur de retour de l'USDT TRC20 n'est PAS fiable ; seul
     * compte que l'appel n'échoue pas et que les soldes varient exactement de `value`.
     */
    function _safeTransfer(address token, address to, uint256 value) private {
        uint256 before = IERC20Minimal(token).balanceOf(address(this));
        uint256 toBefore = IERC20Minimal(token).balanceOf(to);
        (bool ok, ) = token.call(abi.encodeWithSelector(IERC20Minimal.transfer.selector, to, value));
        if (!ok) revert TransferFailed();
        if (before - IERC20Minimal(token).balanceOf(address(this)) != value) revert BalanceMismatch();
        if (IERC20Minimal(token).balanceOf(to) - toBefore != value) revert BalanceMismatch();
    }

    function _safeTransferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, ) = token.call(abi.encodeWithSelector(IERC20Minimal.transferFrom.selector, from, to, value));
        if (!ok) revert TransferFailed();
    }
}
