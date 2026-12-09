/**
 * Réseau Hardhat local uniquement (tests et chaîne locale de développement).
 * La chaîne locale persistante (scripts/persistent-chain.cjs) fixe la date du bloc
 * de genèse via KOLIS_CHAIN_INITIAL_DATE pour que le rejeu de son journal soit
 * reproductible à l'identique.
 * La compilation passe par scripts/compile.ts (solc-js) : Hardhat ne télécharge rien.
 * Aucune configuration Mainnet ici.
 */
module.exports = {
  solidity: '0.8.28',
  networks: {
    hardhat: {
      chainId: 31337,
      hardfork: 'cancun',
      mining: { auto: true },
      ...(process.env.KOLIS_CHAIN_INITIAL_DATE ? { initialDate: process.env.KOLIS_CHAIN_INITIAL_DATE } : {})
    }
  }
};
