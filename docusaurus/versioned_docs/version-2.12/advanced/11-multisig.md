---
description: "Multisig Casper accounts: reading and changing them with cargo odra, collecting signatures through CSPR.cloud or files, odra-cli on a multisig account"
---

# Multisig accounts

A Casper account does not have to be controlled by a single key. It can have several associated
keys, each with a weight, and require that the keys signing a transaction weigh enough together.
This guide shows how to read and change such an account with `cargo odra account`, how the other
keys add their signatures with `cargo odra tx`, and how an [Odra CLI](../tutorials/odra-cli.md)
works from a multisig account.

You need `cargo-odra` 0.2.1 or newer and Odra 2.12 or newer for the CLI part.

## Casper's model

An account has:

- **associated keys**: up to 100 keys (the chainspec's `max_associated_keys`), each with a weight
  from 1 to 255. A new account has one key, its own, with weight 1;
- **two action thresholds**:
  - `deployment`: the weight the signers of a transaction need for the node to accept it;
  - `key_management`: the weight needed to change the associated keys and the thresholds.

The node enforces a few rules on every change:

- `deployment` is at most `key_management`;
- neither threshold is above the total weight of all associated keys;
- weights and thresholds are at least 1.

A transaction can carry signatures of several keys. The node adds the weights of the keys that
signed it; a key that is not associated with the account is rejected, and a sum below `deployment`
is rejected too. The same sum must reach `key_management` when the transaction changes keys or
thresholds.

A misconfigured account can lock itself, and nobody can unlock it:

- if the keys you still control weigh less than `key_management`, you can never change the account
  again (for example, to replace a lost key);
- if they weigh less than `deployment`, the account cannot send anything at all, and its CSPR
  stays where it is.

`cargo odra account` refuses the changes the node would reject and warns about the ones that can
lock you out, but it cannot know which keys you will lose. Keep a key with spare weight in a safe
place, and try every configuration on a testnet first.

## Setup

`cargo odra account` and `cargo odra tx` work outside an Odra project. They read the same
variables as the [Livenet backend](../backends/04-livenet.md), also from a `.env` file in the
current directory:

```bash
export ODRA_CASPER_LIVENET_NODE_ADDRESS=http://localhost:11101   # --node-address
export ODRA_CASPER_LIVENET_CHAIN_NAME=casper-net-1               # --chain-name
export ODRA_CASPER_LIVENET_SECRET_KEY_PATH=./keys/user-1.pem     # --secret-key
```

The flags in the comments override the variables, which is handy when several people sign on one
machine. The examples below run on a local [NCTL](https://github.com/make-software/casper-nctl-docker)
network with its built-in users: `user-1` owns the account, `user-2`, `user-3` and `user-4` are
other keys. `$USER_2` and the like stand for their public keys in hex.

## Reading an account

```bash
cargo odra account info            # the account of your secret key
cargo odra account info $USER_2    # any other account
```

```
Account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
Associated keys (total weight 1):
  account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1  weight 1  (your key)
Thresholds: deployment 1, key_management 1
Balance: 1000000000000000000000000000000000 motes
```

A key is given as a public key in hex (`01` and 64 characters for ed25519, `02` and 66 for
secp256k1) or as an account hash (64 hex characters, with or without the `account-hash-` prefix).
The account shows account hashes, because that is what the node stores.

## Changing an account

```bash
cargo odra account set-key <key> --weight 2      # add a key, or change its weight
cargo odra account remove-key <key>
cargo odra account set-thresholds --deployment 2 --key-management 3
cargo odra account configure --set-key <key>:1 --remove-key <key> --deployment 2 --key-management 2
```

`configure` combines any number of `--set-key` and `--remove-key` with both thresholds. Every
change, however large, is one transaction. It runs the session code of the account manager
(`odra-casper-account-manager`), which installs nothing: it applies the change in an order that
never breaks a threshold on the way, so a single key can, for example, add a second key and raise
both thresholds at once.

Before sending anything, the command reads the account, prints it before and after the change and
checks the result.

**Errors** stop the command (exit code 51) when the node would reject the change: a threshold above
the total weight, `deployment` above `key_management`, a weight or a threshold of 0, more than 100
keys, removing a key the account does not have.

```
$ cargo odra account set-thresholds --deployment 2
🤦  ERROR : The change cannot be applied: the deployment threshold (2) would be above the total weight of all keys (1): nobody could reach it, and the node rejects it.
```

**Warnings** ask `[y/N]` before sending: when you remove your own key, when your key would no
longer reach a threshold on its own, and when the total weight equals `key_management` (losing any
key would then lock key management for good). `--yes` answers for you. Without a terminal and
without `--yes`, nothing is sent (exit code 52).

The other options of every change:

- `--account <key>` changes another account than your key's own, when your key is one of its
  associated keys;
- `--gas <CSPR>` is the payment limit, 2.5 CSPR by default. On NCTL a change consumed 0.2 to
  0.7 CSPR on a quiet network, but up to 3.3 CSPR right after a burst of deploys, when the
  default was not enough for `configure` (exit code 54, out of gas). Raise it when that happens;
  the node charges part of an unused limit too, so do not set it much higher than needed;
- `--offline <dir>` and the CSPR.cloud token are about collecting signatures, below.

### 2-of-2 from a single key

The account's own key adds a second key and raises both thresholds to 2 in one transaction:

```bash
cargo odra account configure --set-key $USER_2:1 --deployment 2 --key-management 2
```

```
Account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
key                                                                             before  after
account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1        1      1 (your key)
account-hash-db6d0c8a529bb157d6f3f67c755cb6e0d2485dabe4771c4fe8b27167efc00515        -      1  added
deployment threshold                                                                 1      2  changed
key_management threshold                                                             1      2  changed
total weight                                                                         1      2  changed
⚠️  WARN : after the change your key(s) weigh 1, below the deployment threshold (2): you will no longer be able to sign transactions for this account on your own
⚠️  WARN : after the change your key(s) weigh 1, below the key_management threshold (2): you will no longer be able to change the account's keys or thresholds on your own
Send the transaction anyway? [y/N] y
💁  INFO : Sent transaction 765fb4c1d0877a338e2d157cfc8bb0b52bcdbabb6c8eeee6c2a489fda7d7eb52, waiting for its execution...
💁  INFO : Transaction 765fb4c1d0877a338e2d157cfc8bb0b52bcdbabb6c8eeee6c2a489fda7d7eb52 executed (gas consumed: 491499522).
Associated keys (total weight 2):
  account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1  weight 1  (your key)
  account-hash-db6d0c8a529bb157d6f3f67c755cb6e0d2485dabe4771c4fe8b27167efc00515  weight 1
Thresholds: deployment 2, key_management 2
```

From now on every transaction of the account needs both keys. Going back is shown in
[Back to a single key](#back-to-a-single-key), once the second key can sign.

## Collecting signatures

When your key alone does not reach the account's current `key_management` threshold, a change is
not sent. It is signed by your key and handed to the other associated keys:

```
💁  INFO : Your key weighs 1, below the account's key_management threshold (2): the other associated keys must add 1 more. The transaction expires at 2026-12-08T12:36:16.569Z.
```

The transaction gets the longest time to live the node accepts, the `transactions.max_ttl` of its
chainspec: 2 hours on Casper 2.x. That is the time the other signers have. An expired transaction
cannot be sent any more; run the command again to start a new one.

The other signers use `cargo odra tx` with their own key. They need neither an Odra project nor
the initiator's files, only the transaction:

```bash
cargo odra tx status <hash|file>    # signers, weights, missing weight, expiry, execution
cargo odra tx sign <hash|file>      # shows the change and who signed, asks, adds your signature
cargo odra tx merge <file> <odra-sig...|signed file...> --output <file>   # offline only
cargo odra tx send <hash|file>      # sends it once the signatures are enough, and waits
```

There are two ways to pass the transaction around: CSPR.cloud (the default) and files.

### Through CSPR.cloud

By default the transaction becomes an *awaiting transaction* on [CSPR.cloud](https://cspr.cloud):
the initiator needs `CSPR_CLOUD_AUTH_TOKEN` (and a CSPR.cloud plan with the awaiting transactions
API), and the chain must be `casper-test` or `casper`. The command prints the hash and waits until
the transaction is executed; `Ctrl+C` stops waiting and leaves it pending.

The other signers look it up and sign it by its hash:

```bash
cargo odra tx status <hash>
cargo odra tx sign <hash>
```

CSPR.cloud sends the transaction on its own **as soon as its signatures reach the account's
`deployment` threshold**, not `key_management`. For a change of keys or thresholds this works only
when the two thresholds are equal. On an account with `deployment` below `key_management`, CSPR.cloud
would send the change with too few signatures, the node would execute it, it would fail and the
payment would be charged. `cargo odra account` therefore stops before creating anything (exit code
58), and `tx sign` refuses a signature that would reach `deployment` without reaching the weight
the transaction needs:

```
🤦  ERROR : CSPR.cloud cannot collect these signatures: it sends a transaction as soon as its signatures reach the account's deployment threshold (2), and this one needs 3: the node would execute it with too few signatures and it would fail, the payment charged. Nothing was sent: run the command again with --offline <dir> and pass the transaction file to the other signers.
```

Use the files for such an account. Without a token, or on another network (NCTL, for instance),
the command stops and says so (exit code 48):

```
🤦  ERROR : Missing configuration: give CSPR_CLOUD_AUTH_TOKEN to collect the signatures on CSPR.cloud, or --offline <dir> to pass a transaction file around.
```

### With files (`--offline`)

With `--offline <dir>`, the transaction is written to `<dir>/<hash>.json` and nothing is sent to
the node. The file can travel any way you like; it holds no secret. This works on every network
and for any thresholds.

```bash
cargo odra account set-key $USER_3 --weight 1 --offline txs
```

```
💁  INFO : Your key weighs 1, below the account's key_management threshold (2): the other associated keys must add 1 more. The transaction expires at 2026-12-08T12:36:16.569Z.
💁  INFO : Wrote txs/cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf.json
Your signature: odra-sig:v1:cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf:015b92dce9d0c3a90d377aeef870fcd4bbcc72e5560e06328fa0ce563a5d223bbd:01f3f50b70ffa0cf347797ef2beb2084cdd99e3ba6ef807bb2b5dfbe944e82a0f67260f4d1f3d768866af8845b9ad3a29c664ba3fd110b22b65799810c258e120c
```

An `odra-sig` line is one signature: the transaction hash, the public key and the signature. It is
short enough for a chat message.

Anyone can check the file:

```bash
cargo odra tx status txs/cf315341….json
```

```
Account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
key                                                                             before  after
account-hash-a3efe107ddba8d3200afe2bcc68d0863c0595e69d5abfad126e371cf6ecfc1ea        -      1  added
account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1        1      1
account-hash-db6d0c8a529bb157d6f3f67c755cb6e0d2485dabe4771c4fe8b27167efc00515        1      1
deployment threshold                                                                 2      2
key_management threshold                                                             2      2
total weight                                                                         2      3  changed
Transaction cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf
Account     account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
Signed by   account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1  weight 1
Weight      1 of 2 (key_management threshold)
Expires     2026-12-08T12:36:16.569Z
Status      1 more weight must sign
Not executed (the node does not have it yet)
```

The change is decoded from the transaction itself, not from anything the initiator wrote next to
it. `tx status` asks the node first, so an executed transaction shows `executed` or `failed: ...`.

A co-signer signs the file. `tx sign` prints the same table, asks, signs the file in place and
prints the `odra-sig` line:

```bash
cargo odra tx sign txs/cf315341….json --secret-key user-2.pem
```

```
...
Sign this transaction? [y/N] y
Your signature: odra-sig:v1:cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf:016f79f45f8e6a5ab745470fc68998353b393427b2494963fa0f8bccc257889a31:0109cb77a6624a608984a301b05fb9891f39f05da89a7f6dbf401f45418ee02abdf39b51c7f6fa0b4c28792df2c2d1fb337a305d01d39383b71bd9172386f1e903
Transaction cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf
Account     account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
Signed by   account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1  weight 1
Signed by   account-hash-db6d0c8a529bb157d6f3f67c755cb6e0d2485dabe4771c4fe8b27167efc00515  weight 1
Weight      2 of 2 (key_management threshold)
Expires     2026-12-08T12:36:16.569Z
Status      ready to send
```

It refuses a key that is not an associated key of the account (exit code 56), because the node
would reject the whole transaction:

```
🤦  ERROR : Your key account-hash-a356a7bb4cacefd4840c28b20362c99eaa80e63371196286797a5c5607a6268a is not an associated key of account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1: its signature would make the node reject the transaction. Not signed.
```

Whoever holds the file with enough signatures sends it. `tx send` refuses while the weight is too
low (exit code 57) and otherwise waits for the execution:

```bash
cargo odra tx send txs/cf315341….json
```

```
...
Status      ready to send
💁  INFO : Sent cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf, waiting for its execution...
💁  INFO : Transaction cf315341e6420fbab37cbc2d4e6d07c04247672e028fe8806e59bcf86a6e3eaf executed (gas consumed: 210557880).
Associated keys (total weight 3):
  account-hash-a3efe107ddba8d3200afe2bcc68d0863c0595e69d5abfad126e371cf6ecfc1ea  weight 1
  account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1  weight 1
  account-hash-db6d0c8a529bb157d6f3f67c755cb6e0d2485dabe4771c4fe8b27167efc00515  weight 1
Thresholds: deployment 2, key_management 2
```

The file can also go to several signers at once. Each signs their own copy and sends back only
the `odra-sig` line (or the signed copy); the initiator adds them to the original:

```bash
cargo odra tx merge txs/cf315341….json 'odra-sig:v1:cf315341…' --output txs/merged.json
cargo odra tx send txs/merged.json
```

```
💁  INFO : Wrote txs/merged.json with 2 signature(s). `cargo odra tx status txs/merged.json` shows whether they are enough.
```

Every signature, whether read from CSPR.cloud, a file or an `odra-sig` line, is checked against the
transaction's hash, so a signature of another transaction or a damaged line is rejected.

## Back to a single key

Removing the other keys and lowering both thresholds to 1 is again one transaction. Here the
account has three keys and `key_management` 3, so `user-2` and `user-3` both sign:

```bash
cargo odra account configure --remove-key $USER_2 --remove-key $USER_3 \
  --deployment 1 --key-management 1 --offline txs
cargo odra tx sign txs/c86f67eb….json --secret-key user-2.pem
cargo odra tx sign txs/c86f67eb….json --secret-key user-3.pem
cargo odra tx send txs/c86f67eb….json
```

```
...
💁  INFO : Transaction c86f67eb8c0a986973efe69e092c7d9049cc5c693895705135b0acfa380847a0 executed (gas consumed: 689866427).
Associated keys (total weight 1):
  account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1  weight 1
Thresholds: deployment 1, key_management 1
```

## Odra CLI on a multisig account

An [Odra CLI](../tutorials/odra-cli.md) (Odra 2.12 or newer) sends from a multisig account when you
name the account and load one or more of its associated keys:

```bash
export ODRA_CASPER_LIVENET_ACCOUNT=account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
export ODRA_CASPER_LIVENET_SECRET_KEY_PATH=./keys/user-1.pem   # an associated key of that account
```

Without `ODRA_CASPER_LIVENET_ACCOUNT`, the caller is the account of the secret key, as before. With
it, every transaction is sent on behalf of that account (it is its initiator) and signed by every
loaded key: `ODRA_CASPER_LIVENET_SECRET_KEY_PATH` and the `ODRA_CASPER_LIVENET_KEY_<n>` keys.

- If the loaded keys reach the account's `deployment` threshold, nothing changes: the CLI sends
  the transaction right away.
- If they do not, the transaction goes to the other signers through a **signing transport**, set
  with `ODRA_CASPER_LIVENET_SIGNING_TRANSPORT`:
  - `cspr-cloud` (the CLI's default on `casper-test` and `casper`): an awaiting transaction on
    CSPR.cloud, as above. It needs `CSPR_CLOUD_AUTH_TOKEN` and works **only on `casper-test` and
    `casper`**, the networks CSPR.cloud serves;
  - `offline:<dir>`: the transaction file in `<dir>`, as above. It works on every network. The
    global `--offline <dir>` flag of the CLI sets it for one command;
  - `none` (the CLI's default on any other chain): refuse to send and say how much weight is
    missing.

On NCTL or any other local network CSPR.cloud can never work, so the CLI defaults to `none` there:
set `offline:<dir>` (or pass `--offline <dir>`). If you set `cspr-cloud` on such a chain anyway,
`config` warns about it. The examples below run on NCTL, so they use files:

```bash
export ODRA_CASPER_LIVENET_SIGNING_TRANSPORT=offline:txs
```

`config` shows the account and the transport:

```bash
cargo run --bin odra_cli -- config
```

```
💁  INFO : Livenet configuration:
💁  INFO :   Node address: http://localhost:11101
💁  INFO :   Chain name: casper-net-1
💁  INFO :   Events URL: http://localhost:18101/events
💁  INFO :   Secret key path: ./keys/user-1.pem
💁  INFO :   Account: account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
💁  INFO :   Signing transport: offline:txs
💁  INFO : Caller address:  account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1
💁  INFO : Contracts file:  resources/casper-net-1-contracts.toml
```

A contract call from a 2-of-2 account, with only `user-1` loaded:

```bash
cargo run --bin odra_cli -- contract BalanceBook deposit --amount 10
```

```
💁  INFO : Calling "contract-package-bf6747e9f54dacbc5a13ec801662b6fe727dde4e0aa41afaf4c413591bfe29d8" directly with entrypoint "deposit".
💁  INFO : Transaction e4f8e320713fe1d8962797687a15a0cac86bb8fae8f6e0b55bba5c5aba14fc03 waits for 1 more weight from the other associated keys of account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1; it expires in 2h.
💁  INFO : It is written to txs/e4f8e320713fe1d8962797687a15a0cac86bb8fae8f6e0b55bba5c5aba14fc03.json. Pass the file to the other signers: each runs `cargo odra tx sign txs/e4f8e320713fe1d8962797687a15a0cac86bb8fae8f6e0b55bba5c5aba14fc03.json`; then `cargo odra tx merge` collects the signatures and `cargo odra tx send` sends it.
💁  INFO : Waiting until the node executes it (at most 2h, until it expires).
```

The CLI keeps waiting, watching the events stream (`ODRA_CASPER_LIVENET_EVENTS_URL`) for the
transaction. The stream has to come from the node's network: the CLI compares the first block of
the stream with the node's block at that height. A stream from another network (a mainnet events
URL next to a testnet node, for example) stops the wait right away, with an error that names both
URLs, instead of waiting until the transaction expires. The transaction was already sent, so check
it on the node before you send it again.

`user-2` signs and sends the file with `cargo odra tx sign` and
`cargo odra tx send`, exactly as for an account change, and the CLI goes on as after any call,
reading the result when there is one:

```
💁  INFO : Transaction "e4f8e320713fe1d8962797687a15a0cac86bb8fae8f6e0b55bba5c5aba14fc03" successfully executed.
💁  INFO : Call executed successfully, but no result was returned.
```

On `casper-test` or `casper` with `cspr-cloud`, the other signers run `cargo odra tx sign <hash>`
instead, and CSPR.cloud sends the transaction when they reach `deployment`.

Without a transport that works, the CLI stops before sending anything. On NCTL with no transport
set (`none`), the error says how much weight is missing and points to `--offline <dir>`. On
`casper-test` or `casper`, the default `cspr-cloud` needs a token; here it had none:

```
🤦  ERROR : Calling BalanceBook::deposit failed with: The loaded keys weigh 1 of the 2 that account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1 needs to send a transaction, so it must wait for the other signatures, but the signing transport is not available: CSPR.cloud needs an access token in CSPR_CLOUD_AUTH_TOKEN. Without one, write the transaction to a file: ODRA_CASPER_LIVENET_SIGNING_TRANSPORT=offline:<dir> (odra-cli --offline <dir>).
```

### One round of signatures per command

Each command gets **one** round of signatures. A second transaction that would need the other keys
again is refused before it is sent. A deploy script that deploys several contracts, for example,
deploys the first one and stops at the second:

```
🤦  ERROR : Deploy error: ExecutionError(ContractDeploymentError("Livenet execution error Refused before sending: `deploy` already handed one transaction to the signing transport, and a command gets one round of signatures from the other keys of a multisig account. This transaction would need another round of signatures from the other keys of account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1 (the loaded keys weigh 1 of the 2 it needs)."))
```

Running the command again continues where it stopped, because the deployed contracts are in the
contracts file. Read-only calls need no signatures and are not limited.

A scenario has to declare that it sends at most one transaction (a deploy, a call or a transfer):

```rust
impl ScenarioMetadata for Erc20TransferScenario {
    const NAME: &'static str = "erc20-transfer";
    const DESCRIPTION: &'static str =
        "Transfers ERC20 tokens to an account and prints the balances";
    // One `transfer` transaction (the balances are read without one).
    const SINGLE_TX: bool = true;
}
```

`SINGLE_TX` is `false` by default. On a multisig account whose loaded keys do not reach
`deployment`, a scenario without it is refused before it starts:

```
🤦  ERROR : Scenario `cep18-transfer` does not run from account account-hash-d6b22d779c284b0388513ea7ea538e77e5b7febdcef3a00a4894439df3d0c3b1: the loaded keys weigh 1 of the 2 it needs to send a transaction, so every transaction waits for the other signers, and the scenario does not declare that it sends only one (ScenarioMetadata::SINGLE_TX). A scenario that needs more than one round of signatures is not supported.
```

A scenario with `SINGLE_TX` runs and gets one transaction; a second one stops it before it is
sent. When the loaded keys reach `deployment`, the flag does not matter.

Why not several rounds? Each round waits up to two hours for people. A scenario whose third
transaction is never signed stops halfway, with the first two executed, and nothing in the
scenario could undo them. Until there is a safe way to run that, a multisig account runs one
transaction per command; load keys that reach `deployment` for anything longer.

## Safety

- **Check what you sign.** `cargo odra tx sign` decodes an account change from the transaction
  itself and shows it before and after; read that, not the description someone sent with it. For
  other transactions (contract calls, transfers, deploys) it shows only
  `Not an account manager transaction: it does not change the keys.` and the signers. The file is
  the transaction in Casper's JSON format: read its target, entry point and arguments there
  before signing.
- **Keep a key with spare weight.** A key that alone reaches `key_management`, kept offline, lets
  you replace any lost key. Without one, losing keys can lock the account for good.
- **Mind the totals.** When the total weight equals `key_management`, losing any key locks key
  management; `cargo odra account` warns about it.
- **Testnet first.** Try the whole configuration, including going back, on a testnet (or NCTL)
  before you touch an account that holds real funds.
- A transaction file holds no secret, only signatures; still, whoever has a file with enough
  signatures can send it until it expires.

## Exit codes

| Code | Meaning |
| --- | --- |
| 48 | Missing configuration (for example no CSPR.cloud token and no `--offline`) |
| 49 | The secret key cannot be read |
| 50 | The node cannot be reached or returned an error |
| 51 | The change cannot be applied (the node would reject it) |
| 52 | Nothing was sent: warnings or a question and no terminal; use `--yes` |
| 53 | The transaction cannot be built, signed or read |
| 54 | The transaction was sent and failed (for example out of gas) |
| 55 | No execution result within `--timeout` |
| 56 | Your key is not an associated key of the account |
| 57 | `tx send`: the signatures are not enough yet |
| 58 | CSPR.cloud would send the transaction with too few signatures; use `--offline` |
