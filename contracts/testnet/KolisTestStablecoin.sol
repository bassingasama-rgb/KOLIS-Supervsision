// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title KolisTestStablecoin — jeton de TEST SANS AUCUNE VALEUR.
 *
 * Utilisé uniquement en local et sur testnet pour simuler USDT/USDC. Ce n'est PAS
 * un stablecoin : il peut être émis librement (robinet limité) par n'importe qui.
 * Le nom et le symbole portent la mention TEST pour éviter toute confusion.
 */
contract KolisTestStablecoin {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    uint256 public totalSupply;
    uint256 public immutable faucetLimit;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory name_, string memory symbol_, uint8 decimals_) {
        name = name_;
        symbol = symbol_;
        decimals = decimals_;
        faucetLimit = 10_000 * 10 ** uint256(decimals_);
    }

    /// Robinet de test : au plus 10 000 unités par appel.
    function faucet(address to, uint256 value) external {
        require(value <= faucetLimit, "TEST: limite du robinet");
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        require(a >= value, "TEST: allowance");
        if (a != type(uint256).max) allowance[from][msg.sender] = a - value;
        _transfer(from, to, value);
        return true;
    }

    function _transfer(address from, address to, uint256 value) private {
        require(to != address(0), "TEST: to=0");
        require(balanceOf[from] >= value, "TEST: solde");
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}
