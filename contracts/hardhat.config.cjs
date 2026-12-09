/**
 * Réseau Hardhat EN MÉMOIRE uniquement (tests et chaîne locale de développement).
 * La compilation passe par scripts/compile.ts (solc-js) : Hardhat ne télécharge rien.
 * Aucune configuration Mainnet ici.
 */
module.exports = {
  solidity: '0.8.28',
  networks: {
    hardhat: {
      chainId: 31337,
      hardfork: 'cancun',
      mining: { auto: true }
    }
  }
};
