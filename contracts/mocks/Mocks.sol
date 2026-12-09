// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * Jetons HOSTILES ou NON STANDARD — exclusivement pour les tests automatisés.
 * Jamais déployés hors de la chaîne locale de test.
 */

abstract contract MockBase {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint8 public decimals = 6;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function approve(address s, uint256 v) external returns (bool) {
        allowance[msg.sender][s] = v;
        return true;
    }

    function _move(address from, address to, uint256 v) internal virtual {
        require(balanceOf[from] >= v, "solde");
        balanceOf[from] -= v;
        balanceOf[to] += v;
    }

    function _spend(address from, uint256 v) internal {
        require(allowance[from][msg.sender] >= v, "allowance");
        allowance[from][msg.sender] -= v;
    }
}

/// Reproduit le comportement de l'USDT TRC20 : transferts effectifs mais valeur de retour `false`.
contract MockUsdtTronLike is MockBase {
    function transfer(address to, uint256 v) external returns (bool) {
        _move(msg.sender, to, v);
        return false;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        _spend(from, v);
        _move(from, to, v);
        return false;
    }
}

/// Jeton qui ne renvoie AUCUNE valeur (style USDT Ethereum historique).
contract MockNoReturnToken is MockBase {
    function transfer(address to, uint256 v) external {
        _move(msg.sender, to, v);
    }

    function transferFrom(address from, address to, uint256 v) external {
        _spend(from, v);
        _move(from, to, v);
    }
}

/// Jeton à frais de transfert (1 %) : doit être rejeté par le contrôle de solde.
contract MockFeeOnTransferToken is MockBase {
    function transfer(address to, uint256 v) external returns (bool) {
        _move(msg.sender, to, v);
        return true;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        _spend(from, v);
        _move(from, to, v);
        return true;
    }

    function _move(address from, address to, uint256 v) internal override {
        require(balanceOf[from] >= v, "solde");
        uint256 fee = v / 100;
        balanceOf[from] -= v;
        balanceOf[to] += v - fee;
    }
}

/// Jeton qui renvoie `false` SANS rien transférer.
contract MockFalseToken is MockBase {
    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }

    function transferFrom(address, address, uint256) external pure returns (bool) {
        return false;
    }
}

interface IEscrowReenter {
    function confirmReceipt(bytes32) external;
    function releaseAfterTimeout(bytes32) external;
    function refundBySeller(bytes32) external;
}

/// Jeton qui tente une ré-entrée dans le séquestre pendant un transfert sortant.
contract MockReentrantToken is MockBase {
    address public target;
    bytes32 public ref;
    bool public armed;
    bool public lastReentryBlocked;

    function arm(address target_, bytes32 ref_) external {
        target = target_;
        ref = ref_;
        armed = true;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        _move(msg.sender, to, v);
        if (armed) {
            armed = false;
            try IEscrowReenter(target).releaseAfterTimeout(ref) {
                lastReentryBlocked = false;
            } catch {
                lastReentryBlocked = true;
            }
        }
        return true;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        _spend(from, v);
        _move(from, to, v);
        return true;
    }
}
