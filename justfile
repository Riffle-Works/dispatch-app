# What CI runs. `just check` is the whole gate.

# The core the integration tests talk to. Tests that need it say so and pass
# without it; set this to run them.
export DISPATCH_CORE_BIN := env_var_or_default("DISPATCH_CORE_BIN", env_var("HOME") / "Sites/dispatch-core/target/debug/dispatch-core")

default: check

fmt:
    cargo fmt --all

fmt-check:
    cargo fmt --all -- --check

lint:
    cargo clippy --workspace --all-targets --locked -- -D warnings

test:
    cargo test --workspace --locked

check: fmt-check lint test

# Tests that open the app's window (macOS, a logged-in session). Slow under load.
check-window:
    cargo build --locked -p dispatch-app
    cargo test --workspace --locked -- --ignored --test-threads=1

# Rewrite the generated command reference after a change to the commands.
# The test that writes it lives in a library; `--lib` skips building the app
# (and GPUI), `--workspace` keeps the features (and so the cache) that
# `just check` builds with.
generate:
    UPDATE_GENERATED=1 cargo test --workspace --lib --locked generated

# Build, sign (and, given notary credentials, notarize) dist/Dispatch_<version>_universal.dmg.
package:
    scripts/package-macos.sh

# The iPhone app (mobile/): its typecheck and tests. Needs Bun, not Xcode.
check-mobile:
    cd mobile && bun install --frozen-lockfile && bun run typecheck && bun test
