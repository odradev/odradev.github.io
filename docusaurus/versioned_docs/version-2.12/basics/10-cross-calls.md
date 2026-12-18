---
sidebar_position: 11
description: "Calling one contract from another: external contracts, contract refs and loading a deployed contract"
---

# Cross calls

To show how to handle calls between contracts, first, let's implement two of them:

```rust title="examples/src/features/cross_calls.rs"
use odra::prelude::*;
use odra::ContractRef;

#[odra::module]
pub struct CrossContract {
    pub math_engine: External<MathEngineContractRef>
}

#[odra::module]
impl CrossContract {
    pub fn init(&mut self, math_engine_address: Address) {
        self.math_engine.set(math_engine_address);
    }

    pub fn add_using_another(&self) -> u32 {
        self.math_engine.add(3, 5)
    }
}

#[odra::module]
pub struct MathEngine;

#[odra::module]
impl MathEngine {
    pub fn add(&self, n1: u32, n2: u32) -> u32 {
        n1 + n2
    }
}
```
`MathEngine` contract can add two numbers. `CrossContract` takes an `Address` in its `init` function and saves it in
storage for later use. If we deploy the `MathEngine` first and take note of its address, we can then deploy
`CrossContract` and use `MathEngine` to perform complicated calculations for us!

To perform a cross-contact call, we use the `External` module component and wrap the `{{ModuleName}}ContractRef` 
that was created for us by Odra:

```rust title="examples/src/features/cross_calls.rs"
pub struct CrossContract {
    pub math_engine: External<MathEngineContractRef>
}
```

and then we use the `math_engine` like any other contract/module:

```rust title="examples/src/features/cross_calls.rs"
self.math_engine.add(3, 5)
```

Alternatively, we could store a raw `Address`, then use the `{{ModuleName}}ContractRef` directly:

```rust title="examples/src/features/cross_calls.rs"
MathEngineContractRef::new(self.env(), math_engine_address).add(3, 5)
```

## Contract Ref
We mentioned `HostRef` already in our [Testing](07-testing.md) article - a host side reference to already deployed contract.

In the module context we use a `ContractRef` instead, to call other contracts.

Similarly to the `HostRef` trait implemetation for the module, the `{{ModuleName}}ContractRef` is generated automatically, 
by the `#[odra::module]` attribute.

The reference implements all the public endpoints to the contract (those marked as `pub` in `#[odra::module]`
impl), and the `{{ModuleName}}ContractRef::address()` function, which returns the address of the contract.

## External Contracts
Sometimes in our contract, we would like to interact with a someone else's contract, already deployed onto the blockchain. The only thing we know about the contract is the ABI.

For that purpose, we use `#[odra:external_contract]` attribute. This attribute should be applied to a trait. The trait defines the part of the ABI we would like to take advantage of.

Let's pretend the `MathEngine` we defined is an external contract. There is a contract with `add()` function that adds two numbers somewhere.

```rust
#[odra::external_contract]
pub trait Adder {
    fn add(&self, n1: u32, n2: u32) -> u32;
}
```

Odra automatically creates the `AdderContractRef` struct (and `AdderHostRef` for tests). The `Adder` trait
itself is kept and both refs implement it, so it can be used as a bound (`fn sum<T: Adder>(adder: &T)`) or
implemented by one of your modules. Having an address, in the module context we can call:

```rust
struct Contract {
    adder: External<AdderContractRef>
}
// in some function
self.adder.add(3, 5)

// or

struct Contract {
    adder: Var<Address>
}
// in some function
AdderContractRef::new(self.env(), address).add(3, 5)
```

:::note
`new()` comes from the `ContractRef` trait, so `use odra::ContractRef;` has to be in scope wherever you
construct a `...ContractRef` by hand.
:::

### Helpers on the refs
A convenience function built from entry point calls is often needed both in a contract (on the
`ContractRef`) and in tests (on the `HostRef`). Instead of writing it twice, put it in an inherent impl
block named after the module or the external contract trait and mark it with `#[odra::ref_helpers]`:

```rust
#[odra::external_contract]
pub trait NameToken {
    fn metadata(&self, id: Maybe<u64>, hash: Maybe<String>) -> String;
}

#[odra::ref_helpers]
impl NameToken {
    pub fn metadata_by_hash(&self, hash: String) -> String {
        self.metadata(Maybe::None, Maybe::Some(hash))
    }
}
```

The block is copied into `impl NameTokenContractRef` and `impl NameTokenHostRef` (the latter only
outside wasm), so `token.metadata_by_hash(hash)` works in a contract and in a test alike. The helpers
may call only what both refs have - the entry points and `contract_address()`. A helper calling an entry point that takes
`&mut self` has to take `&mut self` too.

`self.contract_address()` returns the address of the contract the ref points at, as an `Address`, on
both sides: `HostRef` has always had it, and the `ContractAddress` trait from `odra::prelude` gives it to
every `ContractRef`. The helper needs no imports for it - the generated impls bring the right trait into
scope themselves:

```rust title="examples/src/contracts/balance_checker.rs"
#[odra::ref_helpers]
impl Token {
    /// Returns the tokens the token contract holds itself.
    pub fn own_balance(&self) -> U256 {
        self.balance_of(&self.contract_address())
    }
}
```

### Loading the contract
Sometimes it is useful to load the deployed contract instead of deploying it by ourselves. This is especially useful when we want to test
our contracts in [Livenet](../backends/04-livenet.md) backend. We can load the contract using `load` method on the `Deployer`:

```rust
fn load_erc20(env: &HostEnv) -> Erc20HostRef {
    let address = "hash-d26fcbd2106e37be975d2045c580334a6d7b9d0a241c2358a4db970dfd516945";
    let address = Address::from_str(address).unwrap();
    Erc20::load(env, address)
}
```

With the [Odra CLI](../tutorials/odra-cli.md) the address does not have to be pasted at all:
`Erc20::load_from_default_file(&env)` reads it from the contracts file the `deploy` command wrote.

## Testing
Let's see how we can test our cross calls using this knowledge:

```rust title="examples/src/features/cross_calls.rs"
#[cfg(test)]
mod tests {
    use super::{CrossContract, CrossContractInitArgs, MathEngine};
    use odra::host::{Deployer, NoArgs};
    use odra::prelude::*;

    #[test]
    fn test_cross_calls() {
        let test_env = odra_test::env();
        let math_engine_contract = MathEngine::deploy(&test_env, NoArgs);
        let cross_contract = CrossContract::deploy(
            &test_env,
            CrossContractInitArgs {
                math_engine_address: math_engine_contract.address()
            }
        );
        assert_eq!(cross_contract.add_using_another(), 8);
    }
}
```

Each test begins with a clean instance of the blockchain, with no contracts deployed.
To test an external contract, we first deploy a `MathEngine` contract, although we won't directly utilize it.
Instead, we only extract its address.
Let's continue assuming there is a contract featuring the `add()` function that we intend to utilize.

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use odra::host::{Deployer, HostEnv, NoArgs};
    use odra::prelude::*;
    use odra::ContractRef;

    #[test]
    fn test_ext() {
        let test_env = odra_test::env();
        let adder = AdderContractRef::new(
            Rc::new(test_env.contract_env()),
            get_adder_address(&test_env)
        );
        assert_eq!(adder.add(1, 2), 3);
    }

    fn get_adder_address(test_env: &HostEnv) -> Address {
        let contract = MathEngine::deploy(test_env, NoArgs);
        contract.address()
    }
}
```
