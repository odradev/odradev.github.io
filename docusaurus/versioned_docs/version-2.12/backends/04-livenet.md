---
sidebar_position: 3
description: "Deploying and calling contracts on a real network (NCTL, testnet, mainnet): environment variables, CSPR.cloud, gas, events"
---

# Livenet

The Livenet backend lets us deploy and test the contracts on the real blockchain. It can be a local
test node, a testnet or even the mainnet. It is possible and even recommended using the Livenet backend
to handle the deployment of your contracts to the real blockchain.

Furthermore, it is implemented similarly to Casper or OdraVM,
however, it uses a real blockchain to deploy contracts and store the state.
This lets us use Odra to deploy and test contracts on a real blockchain, but
on the other hand, it comes with some limitations on what can be done in the tests.

The main differences between Livenet and e.g. CasperVM backend are:
- Real CSPR tokens are used to deploy and call contracts. This also means that we need to
pay for each contract deployment and each contract call. Of course, we can use the [faucet](https://testnet.cspr.live/tools/faucet)
to get some tokens for testing purposes, but we still need to specify the amount needed
for each action.
- The contract state is stored on the real blockchain, so we can't just reset the state - 
we can redeploy the contract, but we can't remove the old one.
- Because of the above, we can load the existing contracts and use them in the tests.
- We have no control over the block time. This means that for example, `advance_block_time` function
is implemented by waiting for the real time to pass.

This is also a cause for the fact that the Livenet backend cannot be (yet) used for running
the regular Odra tests. Instead, we can create integration tests or binaries which will
use a slightly different workflow to test the contracts.

## Setup

### Project setup

The Livenet backend lives in a separate crate that is not part of a freshly generated project, so first
add it as an **optional** dependency and put it behind a `livenet` feature:

```toml title="Cargo.toml"
[dependencies]
odra-casper-livenet-env = { version = "2.12.0", optional = true }

[features]
default = []
livenet = ["odra-casper-livenet-env"]
```

Then register the binary you are about to write. Note the double brackets - `[[bin]]` is an array of
tables, and a single `[bin]` is not valid Cargo syntax:

```toml title="Cargo.toml"
[[bin]]
name = "erc20_on_livenet"
path = "bin/erc20_on_livenet.rs"
required-features = ["livenet"]
test = false
```

:::note
Odra projects keep their binaries in `bin/` at the project root, not in `src/bin/` - the same place
`cargo odra new` puts `build_contract.rs` and `cli.rs`.
:::

### Environment setup

Next, we need to provide Odra with some information - the node's RPC address, its events URL, our
private key and the name of the chain we want to use. Optionally, we can add multiple private keys to use
more than one account in our tests. Those values are passed using environment variables. We can use .env
file to store them - let's take a look at an example .env file, created from the [.env.sample] file from the examples folder:

```env
# .env file used by Livenet integration. You can use multiple .env files to manage deploys on multiple chains
# by naming them casper-test.env, casper-livenet.env, etc. and calling the deploy script with the name of the
# ennviroment provided in the "ODRA_CASPER_LIVENET_ENV" variable. For example:
# ODRA_CASPER_LIVENET_ENV=casper-test cargo run --bin livenet_tests --features livenet
# This will load integration.env file first, and then fill the missing values with the values from casper-test.env.

# Required. Path to the secret key of the account that will be used to deploy the contracts.
# If you are using the nctl, you can use the following command to extract the secret key from the container:
#    docker exec mynctl /bin/bash -c "cat /home/casper/casper-nctl/assets/net-1/users/user-1/secret_key.pem" > examples/.node-keys/secret_key.pem
#   docker exec mynctl /bin/bash -c "cat  /home/casper/casper-nctl/assets/net-1/users/user-2/secret_key.pem" > examples/.node-keys/secret_key_1.pem
ODRA_CASPER_LIVENET_SECRET_KEY_PATH=<path to secret_key.pem>

# Required. RPC address of the node that will be used to deploy the contracts.
# See "Node and events addresses" below. For nctl, default is:
# - http://localhost:11101
ODRA_CASPER_LIVENET_NODE_ADDRESS=<node address>

# Required. The node's event stream, where Odra waits for the result of each transaction.
# See "Node and events addresses" below. For nctl, default is:
# - http://localhost:18101/events
ODRA_CASPER_LIVENET_EVENTS_URL=<events url>

# Required. Chain name of the network. The mainnet is "casper" and test net is "casper-test".
# The integration network uses the "integration-test" chain name.
# For nctl default is "casper-net-1"
ODRA_CASPER_LIVENET_CHAIN_NAME=<chain_name>

# Optionally, paths to the secret keys of the additional acccounts. Main secret key will be 0th account.
# The following will work for nctl if you used the command above to extract the secret keys:
# ODRA_CASPER_LIVENET_KEY_1=./keys/secret_key_1.pem
#ODRA_CASPER_LIVENET_KEY_1=<path to secret_key_1.pem>

# Required with CSPR.cloud nodes, which answer "401 authorization is not provided" without it.
# A free token: https://console.cspr.build
# CSPR_CLOUD_AUTH_TOKEN=

# Optionally, you can set the TTL for the deploys. Default is 5 minutes.
# ODRA_CASPER_LIVENET_TTL=

# Optionally, you can set the gas price tolerance for the transactions. Default is 1.
# ODRA_CASPER_LIVENET_GAS_PRICE_TOLERANCE=

# Optionally, pin every read to a past state root hash (hex). Transactions are refused while set.
# ODRA_CASPER_LIVENET_STATE_ROOT_HASH=
```

#### Node and events addresses

| Network | `CHAIN_NAME` | `NODE_ADDRESS` | `EVENTS_URL` |
|---|---|---|---|
| nctl (local, Docker) | `casper-net-1` | `http://localhost:11101` | `http://localhost:18101/events` |
| Testnet, public node | `casper-test` | `https://node.testnet.casper.network` | `https://node.testnet.casper.network/events` |
| Testnet, CSPR.cloud | `casper-test` | `https://node.testnet.cspr.cloud` | `https://node-sse.testnet.cspr.cloud/events` |
| Mainnet, public node | `casper` | `https://node.mainnet.casper.network` | `https://node.mainnet.casper.network/events` |
| Mainnet, CSPR.cloud | `casper` | `https://node.cspr.cloud` | `https://node-sse.cspr.cloud/events` |
| Your own node or a peer | as above | `http://<node-ip>:7777` | `http://<node-ip>:9999/events` |

- The public nodes are run by the Casper Association and need no registration.
- [CSPR.cloud](https://cspr.cloud) provides mainnet and testnet nodes on demand; it needs
  `CSPR_CLOUD_AUTH_TOKEN`, free at [console.cspr.build](https://console.cspr.build). Odra sends
  it as the `authorization` header of the RPC calls and of the event stream. Its event stream is on
  its own host, `node-sse.`; `https://node.testnet.cspr.cloud/events` answers 404.
- A node serves RPC on port `7777` and its event stream on port `9999` by default; the peers of
  a network are listed by the `info_get_peers` RPC call of any node.

The events URL is the node's event stream (Server-Sent Events). Odra opens it before it sends a
transaction and reads the transaction's result from it, so it is required even if you only deploy.
If the stream cannot be opened (a wrong or unreachable URL), or does not open within 30 seconds,
the call fails at once with `Error connecting to event stream: ...` (or
`Timeout connecting to event stream.`) and the transaction is not sent.

With the proper value in place, we can write our tests or deploy scenarios. The smallest possible
program deploys a contract and calls it - the code below is that program. (In the Odra repository
the same steps live in the examples' [Odra CLI](../tutorials/odra-cli.md) as the `erc20-transfer`
scenario: `cargo run --bin odra_cli -- scenario erc20-transfer --amount 1000`.) Let's go through
the code:

```rust
//! Deploys an ERC20 contract and transfers some tokens to another address.
use odra::casper_types::U256;
use odra::host::{Deployer, HostEnv, HostRefLoader, InstallConfig};
use odra::prelude::*;
use odra_modules::erc20::{Erc20, Erc20HostRef, Erc20InitArgs};
use std::str::FromStr;

fn main() {
    let env = odra_casper_livenet_env::env();

    let owner = env.caller();
    let recipient = "hash-2c4a6ce0da5d175e9638ec0830e01dd6cf5f4b1fbb0724f7d2d9de12b1e0f840";
    let recipient = Address::from_str(recipient).unwrap();

    // Deploy new contract.
    let mut token = deploy_erc20(&env);
    println!("Token address: {}", token.address().to_string());

    // Uncomment to load existing contract.
    // let mut token = load_erc20(&env);

    println!("Token name: {}", token.name());

    env.set_gas(3_000_000_000u64);
    token.transfer(&recipient, &U256::from(1000));

    println!("Owner's balance: {:?}", token.balance_of(&owner));
    println!("Recipient's balance: {:?}", token.balance_of(&recipient));
}

/// Loads an ERC20 contract.
fn _load_erc20(env: &HostEnv) -> Erc20HostRef {
    let address = "hash-d26fcbd2106e37be975d2045c580334a6d7b9d0a241c2358a4db970dfd516945";
    let address = Address::from_str(address).unwrap();
    Erc20::load(env, address)
}

/// Deploys an ERC20 contract.
pub fn deploy_erc20(env: &HostEnv) -> Erc20HostRef {
    let name = String::from("Plascoin");
    let symbol = String::from("PLS");
    let decimals = 10u8;
    let initial_supply = Some(U256::from(10_000));

    let init_args = Erc20InitArgs {
        name,
        symbol,
        decimals,
        initial_supply
    };

    env.set_gas(450_000_000_000u64);
    // You may configure a deploy passing `InstallConfig`.
    // Erc20::deploy_with_cfg(env, init_args, InstallConfig::upgradable::<Erc20>())
    Erc20::deploy(env, init_args)
}
```

:::note
The above example is a rust binary, not a test - it is the `[[bin]]` target we registered in
[Project setup](#project-setup).
:::

:::note
`ODRA_CASPER_LIVENET_KEY_1` adds a *second* account, reachable as `env.get_account(1)`. Numbering starts
at 1 and continues with `ODRA_CASPER_LIVENET_KEY_2` and so on - there is no `_KEY_0`, because the 0th
account is the one from `ODRA_CASPER_LIVENET_SECRET_KEY_PATH`.
:::

:::caution
Every deploy needs an explicit gas limit. If `set_gas()` was not called (or was called with `0`),
the deploy is rejected upfront with a `Gas not set` error instead of being sent to the node and
failing there.

The gas amounts above are specific to this ERC20 example. Every contract needs its own budget, and
setting it too low is a different failure: the transaction *is* sent, you get a transaction hash back,
and it fails on-chain with `Out of gas error`. Expect to tune these numbers per contract and per network.
:::

### Gas price tolerance

`ODRA_CASPER_LIVENET_GAS_PRICE_TOLERANCE` sets the highest gas price multiplier a transaction
is allowed to be executed at. The default is `1`, which means the transaction is only executed
while the network runs at its base gas price. Raise it if you want your transactions to go
through also when the network is congested and the gas price goes up - at the cost of paying
more for the same call.

:::note
The default was lowered from `5` to `1` in Odra 2.8.2. If you relied on the old behaviour,
set `ODRA_CASPER_LIVENET_GAS_PRICE_TOLERANCE=5` explicitly.
:::

### Debugging a transaction

`ODRA_LOG_LEVEL` controls how much the Livenet backend prints. It accepts `none`, `error`, `warn`,
`info` (the default) and `debug`. At `debug`, every transaction is pretty-printed as JSON right
before it is sent to the node, which is the quickest way to see what was actually signed:

```bash
ODRA_LOG_LEVEL=debug cargo run --bin erc20_on_livenet --features=livenet
```

### Reading the past

Set `ODRA_CASPER_LIVENET_STATE_ROOT_HASH` to a state root hash and every read - getters, balances,
`HostEnv::get_named_value` and friends - is answered from the chain state as of that root instead
of the latest one. Transactions are refused while the variable is set, because they would execute
at the chain tip and never show up in the pinned view. State root hashes come from
`chain_get_state_root_hash` (`casper-client get-state-root-hash --block-identifier <height>`), or
from the `status` command of an [Odra CLI](../tutorials/odra-cli.md), which also exposes this as
the `--state-root-hash` flag.

### Rate limits and read errors

Nodes and sidecars rate-limit JSON-RPC calls (NCTL and cspr.cloud both do). A burst of getter
calls - a loop over `token.balance_of(..)` for many accounts, say - can be answered with HTTP 429
or a "request was throttled by the node" error. The Livenet backend retries such reads with an
exponential backoff (five attempts, from 200 ms up to about 3 s in total) before giving up, and
logs each retry at `debug` level.

Every read costs the backend RPC calls: getters run your contract code locally and each storage
access is a query to the node. The backend caches the state root hash for up to five seconds (and
drops it after every transaction it sends) and reuses query responses read at that state root, so
repeated reads and the bookkeeping around each call are mostly free - but keep the number of
distinct reads in mind when a script talks to a public node.

When the node cannot be asked at all - it is unreachable, or still throttled after the retries -
the backend stops with the real reason (`Livenet: reading <field> of <contract> failed: ...`)
rather than reporting a missing value, because your contract code would otherwise mistake the
failure for "not set". Run with `ODRA_LOG_LEVEL=warn` or above to see failed queries that were
recovered from.

### Handling a missing configuration

`odra_casper_livenet_env::env()` panics if any of the required variables
(`ODRA_CASPER_LIVENET_SECRET_KEY_PATH`, `ODRA_CASPER_LIVENET_NODE_ADDRESS`,
`ODRA_CASPER_LIVENET_EVENTS_URL`, `ODRA_CASPER_LIVENET_CHAIN_NAME`) is missing or if the
secret key cannot be loaded. If you would rather handle this yourself - for example to prompt
the user for the missing value, as the [Odra CLI](../tutorials/odra-cli.md) does - use
`env_safe()`, which returns a `Result<HostEnv, LivenetError>` instead:

```rust
match odra_casper_livenet_env::env_safe() {
    Ok(env) => { /* use the env */ }
    Err(odra_casper_livenet_env::LivenetError::EnvVariableNotSet(var)) => {
        println!("Please set the {var} environment variable.");
    }
    Err(e) => println!("Livenet misconfigured: {e}")
}
```

## Usage

To run the above code, we simply need to run the binary with the `livenet` feature enabled:

```bash
cargo run --bin erc20_on_livenet --features=livenet
```

For anything beyond a one-off script, register the contracts with an [Odra CLI](../tutorials/odra-cli.md)
instead: it keeps the deployed addresses in `resources/<chain>-contracts.toml`, exposes every entry point
as a command and turns scripts like the one above into named scenarios. The examples in the Odra
repository are organised that way.

:::note
Before executing the binary, make sure you built the wasm file - the Livenet backend deploys the
artifact from `wasm/`, and fails with `Failed to find wasm file` if it is missing:

```bash
cargo odra build
```
:::

To sum up, going from a generated project to a deployed contract takes five steps:

1. Add the `odra-casper-livenet-env` optional dependency and the `livenet` feature to `Cargo.toml`.
2. Register the binary with a `[[bin]]` entry pointing at `bin/<name>.rs`.
3. Write the binary, remembering `env.set_gas(...)` before every deploy and every mutating call.
4. Fill in the `.env` file.
5. Build the wasm with `cargo odra build`, then run
   `cargo run --bin <name> --features=livenet`.

A part of a sample output should look like this:

```bash
...
💁  INFO : Calling "contract-package-b796cf8e527472d7ced8c4f8db5adb30eb577176f4c7ce956675590e0cac4bb8" directly with entrypoint "transfer".
🙄  WAIT : Waiting 10 for V1(TransactionV1Hash(775913daa0ffbded9aaf2216942217d682f03d1c04e6e2560d1e4b3329ebd2d6)).
💁  INFO : Transaction "775913daa0ffbded9aaf2216942217d682f03d1c04e6e2560d1e4b3329ebd2d6" successfully executed.
🔗  LINK : 
Owner's balance: 9000
Recipient's balance: 1000
```
Those logs are a result of the last 4 lines of the above listing.
Each deployment or a call to the blockchain will be noted and will take some time to execute.
We can see that the `transfer` call took over 15 seconds to execute. But calling `balance_of` was nearly instant
and cost us nothing. How it is possible?

:::info
You can see the deployment on http://cspr.live/ - the transfer from the example
can be seen [here](https://integration.cspr.live/deploy/65b1a5d21174a62c675f89683aba995c453b942c705b404a1f8bbf6f0f6de32a).
:::

## How Livenet backend works
All calls of entrypoints executed on a Casper blockchain cost gas - even if they do not change the state.
It is possible, however, to query the state of the blockchain for free.

This principle is used in the Livenet backend - all calls that do not change the state of the blockchain are really executed offline - the only thing that is requested from the
node is the current state. This is why the `balance_of` call was almost instant and free.

Basically, if the entrypoint function is not mutable or does not make a call to an unknown external contract
(see [Cross Calls](../basics/10-cross-calls.md)), it is executed offline and
node is used for the state query only. However, the Livenet needs to know the connection between the contracts
and the code, so make sure to deploy or load already deployed contracts.

A function executed this way behaves as it does in tests:

- `caller()` is the calling account (the `HostEnv` caller), and `call_stack()` starts with it. A
  getter called from another one sees the calling contract as its caller, like on chain.
- If it reverts, its `try_*` call returns the error (`token.try_balance_of(..)` gives `Err`), and the
  plain call panics with it. A revert in a nested getter returns the error of the inner contract, and
  any other panic becomes `VmError::Panic`.

The same applies to [`#[odra(offchain)]`](../advanced/03-attributes.md#offchain) functions, which
always run this way.

## Errors

The node reports a failed transaction only as a number (`User error: 2`). The Livenet backend turns
it back into an `OdraError`: Odra's own errors are recognised by their code, and the errors your
contracts define are looked up by name in the contract schemas, in
`resources/casper_contract_schemas/` of the current directory and of its parents up to the project
root. The schema of the contract that was called is searched first - contracts usually number their
errors 1, 2, 3, so the same code can mean something else in another contract - and the others only
if it has no such error (a contract it called reverted).

Keep the schemas present and up to date with `cargo odra schema`. A code that no schema knows (or an
Odra error code from a newer Odra version) comes back as `VmError::Other` with the node's message.

A deploy or an upgrade whose `init` or `upgrade` reverts returns the contract's error too, named after
the schema of the contract being deployed, and running out of gas returns `OutOfGas`. The
`ContractDeploymentError` is left for a deployment that did not get to run the contract: the wasm
file was not found, the gas was not set or the node could not be reached.

## Gas used

`env.gas_report()` and `env.last_call_gas_cost()` work on Livenet like in the test VMs. The gas
comes from the node's execution result of each transaction the environment sends:

```rust
let mut token = Erc20::deploy(&env, init_args);
token.transfer(&recipient, &U256::from(10));
println!("{}", env.gas_report());
// Wasm deploy: Erc20.wasm - 259.888293669 CSPR
// Contract call: transfer - 0.50742048 CSPR
println!("{}", env.last_call_gas_cost()); // 507420480
```

- The figure is the gas the transaction consumed, not the payment you set with `env.set_gas` -
  Casper charges the whole payment limit, so the two differ.
- Failed transactions are reported as well. A CSPR transfer updates `last_call_gas_cost` but is not
  listed in the report.
- Getters run on your machine and send no transaction, so they don't change either value.
- Each worker environment of [`HostEnv::concurrently`](#doing-several-things-at-once) has its own
  report.

A getter that reads a validator's bid with `self.env().get_validator_info(..)` works on Livenet too:
the bid is read from the node, and a validator without a bid gives `None`.

## Native events

Native events emitted by the transactions this environment sends are readable the usual way
(`native_events_count`, `get_native_event`, `last_call().emitted_native_events`). Casper keeps a
message's payload only in the execution result of its transaction, so events emitted earlier, or by
someone else, are not visible; see [Events](../basics/09-events.md#native-events-on-livenet).

## Doing several things at once

Every transaction waits for its block and every read is a round trip to the node, so a script that
deploys five contracts or reads fifty balances spends most of its time waiting. `HostEnv::concurrently`
runs one closure per item, spread over a few worker threads, each with its own node connection and its
own `HostEnv` (same caller and gas as yours), and returns the results in the order of the items:

```rust title="examples/bin/odra_cli.rs"
env.set_gas(cspr!(450));
let addresses = env.concurrently((0..count).collect(), |env, i| {
    let mut args = erc20_args();
    args.name = format!("Plascoin {i}");
    Erc20::deploy(env, args).address()
});
let tokens: Vec<Erc20HostRef> = addresses.iter().map(|a| Erc20::load(env, *a)).collect();

let supplies = env.concurrently(addresses, |env, address| {
    Erc20::load(env, address).total_supply()
});
```

The closure gets the environment to use; it cannot capture yours (a `HostEnv` cannot be sent to
another thread, the compiler says so). Deploy inside, return the address, and `load` it in your own
environment. The same code runs on OdraVM and CasperVM, where the items simply run one after another,
so a test written this way needs no livenet.

`cargo run --bin odra_cli --features livenet -- scenario concurrent` runs this against your node and
prints how long the reads take one after another and concurrently.

At most 8 worker threads run at once. A public node may limit how many connections one client keeps
open, a local one may take more; set `ODRA_MAX_THREADS` to change the limit for every `concurrently`
call, or pass it to a single call with `concurrently_with`:

```rust
// A single worker thread: one request at a time, for a node that allows one connection.
let supplies = env.concurrently_with(1, addresses, |env, address| {
    Erc20::load(env, address).total_supply()
});
```

`0` counts as `1`, and an `ODRA_MAX_THREADS` that is not a number panics rather than falling back
to the default. On OdraVM and CasperVM the limit changes nothing.

## Async code

The livenet `HostEnv` is synchronous, like every other backend. Underneath, `CasperClient` in
`odra-casper-rpc-client` is async: every network call exists twice, `xxx` (blocking) and `xxx_async`.
An async program (a web service, a `#[tokio::main]` tool) can use the client directly and run several
calls at once:

```rust
let client = CasperClient::new(CasperClientConfiguration::from_env()?);
let balances = futures::future::join_all(
    accounts.iter().map(|account| client.get_balance_async(account))
).await;
```

The blocking calls drive the async ones on a process-wide Tokio runtime. They also work inside a
multi-thread Tokio runtime, which is what `#[tokio::main]` gives you; inside a current-thread runtime
they refuse to run (blocking there would stall every other task), so use the async flavour or
`tokio::task::spawn_blocking`.

## Multiple environments

It is possible to have multiple environments for the Livenet backend. This is useful if we want to easily switch between multiple accounts,
multiple nodes or even multiple chains.

To do this, simply create a new `.env` file with a different prefix - for example, `integration.env` and `mainnet.env`.
Then, pass the `ODRA_CASPER_LIVENET_ENV` variable with value either `integration` or `mainnet` to select which file
has to be used first. If your `integration.env` file has a value that IS present in the `.env` file, it will
override the value from the `.env` file.

```bash
ODRA_CASPER_LIVENET_ENV=integration cargo run --bin odra_cli --features=livenet -- deploy
```

To sum up - this command will firstly load the `integration.env` file and then load the missing values from `.env` file.

[.env.sample]: https://github.com/odradev/odra/blob/release/2.12.0/examples/.env.sample
[odra_cli.rs]: https://github.com/odradev/odra/blob/release/2.12.0/examples/bin/odra_cli.rs