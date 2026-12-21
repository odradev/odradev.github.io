---
description: "Deploying contracts from a contract: a module with factory=on and the factory it generates, or a factory with its own logic (factory_of)"
---

# Factory

The Factory pattern is a design pattern used in smart contracts to create, manage, and keep track of other smart contracts. A factory contract is a contract that deploys other contracts, acting as a centralized registry for all the contracts it has created. This pattern is particularly useful for applications that require standardized, on-demand contract creation, such as deploying new trading pairs for a DEX, launching NFT collections, or creating instances of multi-signature wallets.

## A Plain Odra Module

Before we create a factory, let's define the contract we want to produce. Here is a simple `Counter` contract. It's a standard Odra module with a constructor that initializes the counter value, an increment method, and a getter for the current value.

```rust
#[odra::module]
pub struct Counter {
    value: Var<u32>
}

#[odra::module]
impl Counter {
    pub fn init(&mut self, value: u32) {
        self.value.set(value);
    }

    pub fn increment(&mut self) {
        self.value.set(self.value.get_or_default() + 1);
    }

    pub fn value(&self) -> u32 {
        self.value.get_or_default()
    }
}
```

## Creating a Factory in Odra

Turning our `Counter` contract into a factory is as simple as adding the `factory=on` attribute to both the `struct` and `impl` blocks of the module.
Odra will use this to automatically generate the factory logic.

Let's update our `Counter` contract to be factory-enabled:

```rust
#[odra::module(factory=on)]
pub struct Counter {
    // ... previous fields remain unchanged ...
}

#[odra::module(factory=on)]
impl Counter {
   // ... previous methods remain unchanged ...
}
```

## Generated Factory Module

By adding `factory=on`, you instruct the framework to automatically generate a new, dedicated factory module for your
contract. For our `Counter` contract, Odra will generate a `CounterFactory` module.

This generated factory contract comes with a set of built-in entry points for managing the lifecycle of child contracts. 
You do not need to write any of this logic yourself. 

:::note
The generated factory contract does not include any public entry points beyond the factory management functions.
:::


## Factory Entry Points

The generated factory contract exposes a standardized set of management entry points. It does not have any other public entry points.

-  `new_contract(contract_name: String, ...init_args) -> (Address, URef)`: Deploys a new instance of the child contract. The arguments required by the child's `init` function - for `Counter`, just `value: u32` - must be passed along with a unique contract name. It returns the address of the newly created contract and an access `URef` to it.
-  `upgrade_child_contract(contract_name: String)`: Upgrades a single child contract (previously created by this factory) to the latest version of the child contract's Wasm. Except the contract name, it also takes the `upgrade` function arguments of the child contract.
-  `batch_upgrade_child_contract<T: Into<odra::casper_types::RuntimeArgs>>(args: BTreeMap<String, T>)`: Upgrades a list of child contracts in a single transaction. This entry point is a more gas-efficient way to upgrade multiple child contracts at once but requires more complex argument handling.

## Testing the Factory

Factories work on both test backends, so the tests below run with `cargo odra test` (OdraVM) as well
as `cargo odra test -b casper`. OdraVM mimics Casper: a child's `init` and `upgrade` see the caller of
the factory as their caller, only the account that deployed the factory can upgrade its children, the
events of the children are tracked, and a child whose `init` or `upgrade` reverts leaves nothing
behind.

:::note
A few details are still simplified on OdraVM:

- The access `URef` returned by `new_contract` is a stand-in derived from the child's address.
- The upgrade permission check compares the direct caller with the deployer of the factory, where
  Casper checks group access.
- A factory opened with `HostRefLoader::load` has no recorded deployer, so its children cannot be
  upgraded there.
:::

Remember to register both the child contract and the generated factory module in `Odra.toml`, otherwise
their wasm files are never built:

```toml
[[contracts]]
fqn = "counter::Counter"

[[contracts]]
fqn = "counter::CounterFactory"
```

With the factory being automatically generated, testing becomes straightforward. 

You can still deploy and interact with the `Counter` contract as a standalone module,
but now you can also deploy it via the `CounterFactory`.

```rust
use odra::{
    host::{Deployer, HostRef, NoArgs},
    prelude::*,
};

use super::{
    Counter, CounterFactory, CounterFactoryContractDeployed, CounterHostRef, CounterInitArgs
};

#[test]
fn test_standalone_module() {
    let env = odra_test::env();
    let mut counter_ref = Counter::deploy(&env, CounterInitArgs { value: 1 });
    assert_eq!(counter_ref.value(), 1);
    counter_ref.increment();
    assert_eq!(counter_ref.value(), 2);
}

#[test]
fn test_factory() {
    let env = odra_test::env();
    // Deploy the factory contract
    let mut factory_ref = CounterFactory::deploy(&env, NoArgs);
    // Use the factory to deploy a new Counter contract with initial value 10
    let (address, _access_uref) = factory_ref.new_contract(String::from("Counter"), 10);
    assert!(env.emitted_event(
        &factory_ref,
        CounterFactoryContractDeployed {
            contract_address: address,
            contract_name: String::from("Counter")
        }
    ));
    // Interact with the newly deployed Counter contract
    let mut counter_ref = CounterHostRef::new(address, env);
    // Increment the counter
    counter_ref.increment();
    // The value should now be 11
    assert_eq!(counter_ref.value(), 11);
}

```

:::note
Along with the factory contract, Odra also generates an event struct for contract deployment events. In our case,
it's `CounterFactoryContractDeployed`, which is emitted every time a new `Counter` contract is created via the factory.
:::

## Upgrading Child Contracts
One of the powerful features of the factory pattern is the ability to upgrade child contracts. 
When you upgrade the factory contract itself, it can also upgrade all previously deployed child contracts to the new version.

To enable this, ensure that your factory contract is deployed with an upgradable configuration.
When you upgrade the factory, you can call the `upgrade_child_contract` or `batch_upgrade_child_contract` methods to upgrade 
individual or multiple child contracts respectively. Learn more about contract upgrades in the [Upgrades](../tutorials/upgrades.md) section.

```rust
#[odra::module(factory=on)]
pub struct CounterV2 {
    value: Var<u32>
}

#[odra::module(factory=on)]
impl CounterV2 {
    // ... v1 methods remain unchanged ...

    pub fn upgrade(&mut self, new_value: u32) {
        self.value.set(new_value);
    }
}

#[cfg(test)]
mod test {
    use odra::{
        host::{Deployer, HostRef, InstallConfig, NoArgs},
        prelude::*,
        VmError
    };
    use super::*;

    #[test]
    fn test_factory_upgrade_works() {
        let env = odra_test::env();
        // Deploy the factory contract
        let mut factory = CounterFactory::deploy_with_cfg(
            &env,
            NoArgs,
            InstallConfig::upgradable::<CounterFactory>()
        );
        let (ten_address, _) = factory.new_contract(String::from("FromTen"), 10);
        let (two_address, _) = factory.new_contract(String::from("FromTwo"), 2);
        let (three_address, _) = factory.new_contract(String::from("FromThree"), 3);
        let (hundred_address, _) = factory.new_contract(String::from("FromHundred"), 100);

        // Upgrade the factory contract
        let result = CounterV2Factory::try_upgrade(&env, factory.address(), NoArgs);
        assert!(result.is_ok());

        let mut factory = result.unwrap();
        // Upgrade individual child contracts
        factory.upgrade_child_contract(String::from("FromTen"), 122);
        factory.upgrade_child_contract(String::from("FromTwo"), 11);

        // Verify upgraded values
        assert_eq!(CounterHostRef::new(ten_address, env.clone()).value(), 122);
        assert_eq!(CounterHostRef::new(two_address, env.clone()).value(), 11);

        // Batch upgrade child contracts
        let args = vec![
            ("FromTwo".to_string(), 42u32),
            ("FromThree".to_string(), 42u32),
            ("FromHundred".to_string(), 1000u32),
        ]
        .into_iter()
        .map(|(contract_name, new_value)| (contract_name, CounterV2UpgradeArgs { new_value }))
        .collect::<BTreeMap<_, _>>();
        factory.batch_upgrade_child_contract(args);

        // Verify upgraded values
        assert_eq!(CounterHostRef::new(ten_address, env.clone()).value(), 122);
        assert_eq!(CounterHostRef::new(two_address, env.clone()).value(), 42);
        assert_eq!(CounterHostRef::new(three_address, env.clone()).value(), 42);
        assert_eq!(
            CounterHostRef::new(hundred_address, env.clone()).value(),
            1000
        );
    }
}
```

In the above example, we utilized the `CounterV2UpgradeArgs` struct to pass the new initialization parameters during the upgrade process.
We can do this becase any `UpgradeArgs` struct implements the `Into<RuntimeArgs>` trait, allowing seamless conversion when upgrading contracts.

## A Factory With Its Own Logic

The generated factory has a fixed set of entry points and no state. When the factory itself needs logic, such as access control, validation of the child's arguments, a registry of children, or its own `init` and `upgrade`, write the factory as an ordinary module and let it deploy its children with the `Children` submodule:

- the child says `factory = CounterFactory` on its `struct` and `impl` blocks: its code is built into the wasm of `CounterFactory`,
- the factory says `factory_of = Counter` on its `struct` and `impl` blocks, and keeps its children in a `SubModule<Children<Counter>>` field.

A factory has children of one type. The compiler checks that the two attributes name each other, so a misspelled factory name fails the build.

```rust
use odra::factory::Children;
use odra::prelude::*;
use odra_modules::access::Ownable;

#[odra::odra_error]
pub enum CounterError {
    NotOwner = 1,
    NotFactory = 2,
    StartTooBig = 3
}

#[odra::module(factory = CounterFactory, errors = CounterError)]
pub struct Counter {
    factory: Var<Address>,
    owner: Var<Address>,
    value: Var<u32>
}

#[odra::module(factory = CounterFactory)]
impl Counter {
    pub fn init(&mut self, owner: Address, start: u32) {
        // The factory installs the counter, so it is the caller of `init`.
        self.factory.set(self.env().caller());
        self.owner.set(owner);
        self.value.set(start);
    }

    pub fn upgrade(&mut self, bonus: u32) {
        // The factory upgrades the counter, so it is the caller of `upgrade`.
        if Some(self.env().caller()) != self.factory.get() {
            self.env().revert(CounterError::NotFactory);
        }
        self.value.add(bonus);
    }

    pub fn increment(&mut self) {
        if Some(self.env().caller()) != self.owner.get() {
            self.env().revert(CounterError::NotOwner);
        }
        self.value.add(1);
    }

    pub fn value(&self) -> u32 {
        self.value.get_or_default()
    }
}

#[odra::module(factory_of = Counter, errors = CounterError)]
pub struct CounterFactory {
    counters: SubModule<Children<Counter>>,
    ownable: SubModule<Ownable>,
    max_start: Var<u32>
}

#[odra::module(factory_of = Counter)]
impl CounterFactory {
    pub fn init(&mut self, max_start: u32) {
        let caller = self.env().caller();
        self.ownable.init(caller);
        self.max_start.set(max_start);
    }

    pub fn upgrade(&mut self, max_start: u32) {
        self.max_start.set(max_start);
    }

    /// Anyone opens a counter under a free name and owns it.
    pub fn create_counter(&mut self, name: String, start: u32) -> Address {
        if start > self.max_start.get_or_default() {
            self.env().revert(CounterError::StartTooBig);
        }
        let owner = self.env().caller();
        self.counters.deploy(&name, CounterInitArgs { owner, start })
    }

    /// Owner only: moves the counters to the code of `Counter` in the factory's current wasm.
    pub fn upgrade_counters(&mut self, names: Vec<String>, bonus: u32) {
        self.ownable.assert_owner(&self.env().caller());
        for name in names {
            self.counters.upgrade(&name, CounterUpgradeArgs { bonus });
        }
    }

    pub fn counter(&self, name: String) -> Option<Address> {
        self.counters.get(&name)
    }

    delegate! {
        to self.counters { fn len(&self) -> u32; fn is_empty(&self) -> bool; }
        to self.ownable { fn get_owner(&self) -> Address; }
    }
}
```

Only `CounterFactory` goes to `Odra.toml`: the code of `Counter` is in its wasm. `Counter` can still be listed and deployed on its own as well.

```toml
[[contracts]]
fqn = "counter::CounterFactory"
```

What `Children` does:

- `deploy(name, init_args)` installs a child under a name, runs its `init` with the factory as the caller and emits `ChildDeployed { kind, name, address }`. An empty or taken name, or one longer than 64 bytes, reverts, and so does a reverting `init`; nothing is installed then.
- `upgrade(name, upgrade_args)` upgrades the child to the code of the child type in the factory's current wasm, runs its `upgrade` with the factory as the caller and emits `ChildUpgraded`. The children of a factory generated with `factory=on` are found under the same names, so a factory with its own logic can take them over.
- `get`, `get_or_revert`, `name_of`, `len`, `is_empty` and `names(offset, limit)` read the children.

`Children` checks no access: the factory's entry points decide who may deploy or upgrade a child (in the example, anyone may create a counter, only the owner may upgrade them). `kind` in the events is the name of the child's type, so after an upgrade to `CounterV2` it says `CounterV2`; the `name` stays the same.

The factory and its child share one wasm, so they cannot have an entry point of the same name, except `init` and `upgrade`: when `Children` runs a child's `init` or `upgrade`, the factory's export runs the child's. A factory without an `init` or `upgrade` of its own still gets these exports, for its children. Two entry points with the same name fail to compile with an error that names the entry point.

### Testing

The factory is deployed and called like any module; the child is called with its own host ref:

```rust
use odra::factory::ChildDeployed;
use odra::host::{Deployer, HostRef};

#[test]
fn counter_factory() {
    let env = odra_test::env();
    let alice = env.get_account(1);
    let mut factory = CounterFactory::deploy(&env, CounterFactoryInitArgs { max_start: 100 });

    env.set_caller(alice);
    let address = factory.create_counter(String::from("alice"), 10);
    assert!(env.emitted_event(
        &factory,
        ChildDeployed {
            kind: String::from("Counter"),
            name: String::from("alice"),
            address
        }
    ));
    assert_eq!(factory.counter(String::from("alice")), Some(address));

    let mut counter = CounterHostRef::new(address, env.clone());
    counter.increment();
    assert_eq!(counter.value(), 11);

    assert_eq!(
        factory.try_create_counter(String::from("alice"), 1),
        Err(ExecutionError::ChildNameTaken.into())
    );
}
```

The host can also find a child by its name without calling the factory: `env.child_address(&factory.address(), "alice")` returns `Some(address)`, and `None` for a name the factory does not use. It works for the children of a factory generated with `factory=on` too. The [Odra CLI](../tutorials/odra-cli.md#child-command) uses it in its `child` command.

### Migrating the children

A new version is a new pair of modules with the same storage layout, `CounterV2` with `factory = CounterFactoryV2` and `CounterFactoryV2` with `factory_of = CounterV2` and a `SubModule<Children<CounterV2>>` field in the place of the old one. The migration takes two steps:

1. Upgrade the factory: `CounterFactoryV2::try_upgrade` installs the new wasm, with the code of `CounterV2` in it, and runs the factory's own `upgrade`. The children still run the old code.
2. Upgrade the children: call the factory's entry point that runs `Children::upgrade`, in batches if there are many (`names(offset, limit)` lists them).

```rust
#[test]
fn counters_migrate() {
    let env = odra_test::env();
    let mut factory = CounterFactory::deploy_with_cfg(
        &env,
        CounterFactoryInitArgs { max_start: 100 },
        InstallConfig::upgradable::<CounterFactory>()
    );
    let address = factory.create_counter(String::from("a"), 10);

    // 1. The factory: new wasm, the factory's own upgrade runs.
    let mut factory = CounterFactoryV2::try_upgrade(
        &env,
        factory.address(),
        CounterFactoryV2UpgradeArgs { max_start: 50 }
    )
    .unwrap();
    // 2. The counters, by the factory's owner.
    factory.upgrade_counters(vec![String::from("a")], 5);
    assert_eq!(CounterV2HostRef::new(address, env.clone()).value(), 15);
}
```

The full example, with a contract that creates counters through the factory's `ContractRef` and a factory without its own `init` and `upgrade`, is in [examples/src/factory/children.rs](https://github.com/odradev/odra/blob/release/2.13.0/examples/src/factory/children.rs) (there the modules are named `ChildCounter` and `ChildCounterFactory`).

## Conclusion

In this section, we explored how to implement the Factory pattern in Odra by simply adding the `factory=on` attribute to our module.
This enables automatic generation of a factory contract that can deploy and manage instances of the child contract.
We also discussed how to upgrade child contracts through the factory, leveraging Odra's built-in upgrade mechanisms.
When the factory needs logic of its own, `factory_of` and `Children` make it an ordinary module that deploys and upgrades its children from its own entry points.
