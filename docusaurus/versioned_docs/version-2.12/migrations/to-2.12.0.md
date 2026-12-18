---
sidebar_position: 8.5
description: "Mostly fixes: code that may stop compiling, behaviour that changed, odra-cli amounts, multisig accounts"
---

# Migration guide to v2.12.0 from 2.11

Most projects need no changes for Odra v2.12.0. Bump the version of every `odra*` crate:

```toml
odra = "2.12.0"
```

and update the build tool:

```bash
cargo install cargo-odra --locked
```

Odra 2.12 is mostly fixes, plus [multisig accounts](../advanced/11-multisig.md) on livenet and in the
CLI, and `odra-storage-reader` on crates.io. A few of the fixes make code that compiled before stop
compiling, and a few change what a call does. Each item below says what to look for. The
[CHANGELOG](https://github.com/odradev/odra/blob/release/2.12.0/CHANGELOG.md) has the full list.

## Code that may stop compiling

- **An entry point's mutability comes from the receiver's reference.** `self: &mut Self` is
  `&mut self` now (it used to be read as read-only and did not compile), and `mut self: &Self` is
  `&self`: its `HostRef` method takes `&self` and has no `_no_ret` variants any more, and the schema
  says `is_mutable: false`. Code that called those `_no_ret` variants has to call the method itself.
- **`#[cfg(..)]` on `init` or `upgrade` is rejected.** Put the cfg inside the function or on the
  module.
- **`#[cfg(..)]` on a field of a tuple variant** of an `#[odra::odra_type]` enum
  (`Circle(#[cfg(..)] u32)`) is rejected. Give the variant named fields to put one behind a cfg.
  On a named field, a module field or an entry point, `#[cfg(..)]` now applies to everything Odra
  generates for it.
- **A unit enum discriminant above 255 is rejected** by `#[odra::odra_type]`. Such a value was
  truncated to one byte on the wire, so it could be read back as another variant.
  `#[odra::odra_error]` keeps its `u16` codes.
- **A user error code is at most 64534.** `#[odra::odra_error]` rejects a variant whose code, written
  or implied, is 64535 or more; such a variant always reverted with `UserErrorTooHigh` instead of its
  own code.
- **Types inside the variants of an enum with data need `SchemaCustomTypes`**, as the field types of a
  struct already do. Odra types and the built-in types have it.
- **`Erc721Base::transfer` is gone.** Call `transfer_from_owner`, which reverts with
  `NotAnOwnerOrApproved` when `from` does not own the token, or `raw_transfer` for the old behaviour
  in a module that checks ownership itself.
- **`CasperClientConfiguration` has two new fields**, `account` and `signing_transport`. A
  configuration written out field by field needs `account: None` and
  `signing_transport: Default::default()`.

## Schemas and generated clients

- The schema of an `#[odra::odra_type]` enum with data gives each variant the tag it is serialized
  with (its position), not its Rust discriminant, and lists the custom types its variants use. The
  bytes do not change, but a committed schema of such an enum, or a client generated from it, is out
  of date: run `cargo odra schema` again and regenerate the client.
- The client `cargo odra generate-client` writes takes its `Address`, `U256` and other class
  arguments by reference, so a page can use the same object for a second call. Regenerate the client
  to get it; the TypeScript signatures do not change.

## Behaviour that changed

Worth a look if a test or a script starts to fail after the bump:

- **Factories refuse a child name that is taken.** `new_contract` reverts with
  `ExecutionError::CannotOverrideKeys` when the name is already a named key of the factory, or is
  reserved (empty, starting with `__` or ending with `_access_token`). A deployed factory gets the
  check when it is upgraded to a wasm built with 2.12.
- **`HostEnv::get_event::<T>` checks the event's name.** An event of another type returns
  `EventError::UnexpectedType` instead of being parsed as `T`, so a test that asserted the wrong event
  and passed now fails.
- **`ContractEnv::verify_signature` rejects bytes after the signature.** Pass the signature alone.
  This also applies to `Cep2612::permit` and the `Cep3009` authorizations.
- **A burned ERC-721 token does not exist**, so calls on it revert with `InvalidTokenId` and the id can
  be minted again. `Erc721Token::mint` emits a `Transfer` event.
- **`List::get` returns `None` past `len()`**, also for an index `pop` just removed.
- **OdraVM stakes like Casper.** `staked_amount` of a validator is its own stake, without the
  delegations, and undelegating more than the delegation unbonds all of it.
- **Livenet connects to the event stream before it sends a transaction.** A wrong or unreachable
  `ODRA_CASPER_LIVENET_EVENTS_URL` now fails the call before anything is sent. A direct contract call
  (without the proxy) that attaches a value fails before it is sent; send a value through the proxy,
  as `HostEnv::call_contract` does.
- **`CSPR_CLOUD_AUTH_TOKEN` is sent** to the node and the event stream, so CSPR.cloud nodes work on
  livenet.

## Odra CLI amounts

Every amount takes the same notation now: a plain whole number is taken as it is (motes for a CSPR
amount), and `X.Y cspr` (`20cspr`, `2.5 cspr`) is CSPR. That holds for `--gas`, `--attached_value`,
`transfer --amount` and every unsigned argument from `U32` up. A decimal without the suffix
(`--gas 2.5`), which 2.11 read as CSPR, is refused with a hint to add `cspr`:

```bash
# before
cargo run --bin my_project_cli -- contract MyToken mint --amount 100 --gas 2.5
# after
cargo run --bin my_project_cli -- contract MyToken mint --amount 100 --gas 2.5cspr
```

Check scripts that pass a decimal, and remember that `transfer --amount 5` sends 5 motes; write `5cspr`
for 5 CSPR.

## Multisig accounts

Nothing to change unless you want to use one. Set `ODRA_CASPER_LIVENET_ACCOUNT` to the account hash
and the loaded keys sign for that account; when they do not reach its `deployment` threshold, the CLI
hands the transaction to the other signers through CSPR.cloud or as a file. See
[Multisig accounts](../advanced/11-multisig.md).
