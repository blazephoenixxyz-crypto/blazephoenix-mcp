#!/usr/bin/env python3
# Records scripts/fixtures/verify-vectors.json: swapExactIn calldata cases and the verdict of an
# independent verifier on each, the Hermes plugin's bp.verify_swap (Python, its own ABI codec).
# The MCP verify_calldata tool is held to the same accept/refuse and the same mismatch fields.
#
#   python3 -I scripts/fixtures/record-verify-vectors.py <hermes-plugin checkout> > scripts/fixtures/verify-vectors.json
#
# The bytes are built here with the Hermes encoder, never with the code under test. `now` is fixed.
import json
import subprocess
import sys

hermes = sys.argv[1]
sys.path.insert(0, hermes)
import bp  # noqa: E402

NOW = 1_800_000_000
WETH = "0x4200000000000000000000000000000000000006"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
MID = "0x50c5725949a6f0c72e6c4a641f24049a917db0cb"
RCP = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
OTHER = "0x00000000000000000000000000000000000000aa"
ZERO = "0x" + "00" * 20
POOL = "0x00000000000000000000000000000000000000b1"


def leg(pool=POOL):
    # pool, hooks, kind, fee, tickSpacing, zeroForOne, stable, amountIn, amountOut, extra
    return [pool, ZERO, 1, 500, 10, True, False, 0, 0, "0x" + "00" * 32]


def hop(tin, tout, legs=None):
    return [tin, tout, 10**18, 3_000 * 10**6, [leg()] if legs is None else legs]


def route(hops):
    return [hops, 3_000 * 10**6, 3_000 * 10**6, 2_990 * 10**6, 5, 10**18, 200_000, False, False]


ONE = route([hop(WETH, USDC)])
AMT, MIN = 10**18, 2_990 * 10**6


def calldata(r=ONE, amt=AMT, mn=MIN, to=RCP, dl=NOW + 120):
    return bytes.fromhex(bp.SEL_SWAP) + bp._enc(bp.SWAP_IN, [r, amt, mn, to, dl])


SFX = bp.BUILDER_SUFFIX[8453]
BASE, OP = 8453, 10
cases = []


def case(name, chain, data, want=None, to=None, value="0", note=None, mcp_local=None):
    w = dict(tokenIn=WETH, tokenOut=USDC, amountIn=str(AMT), recipient=RCP, minOut=str(MIN))
    w.update(want or {})
    tx = {"to": to if to is not None else bp.CHAINS[chain]["router"], "data": "0x" + data.hex(), "value": value}
    try:
        r = bp.verify_swap(chain, tx, token_in=w["tokenIn"], token_out=w["tokenOut"], amount_in=int(w["amountIn"]),
                           recipient=w["recipient"], min_out=int(w["minOut"]),
                           deadline=int(w["deadline"]) if "deadline" in w else None, now=NOW)
        verdict = {"ok": True, "checked": r["checked"]}
    except bp.BPError as e:
        verdict = {"ok": False, "code": e.code, "error": str(e), "mismatches": (e.details or {}).get("mismatches", [])}
    c = {"name": name, "chainId": chain, "tx": tx, "want": w, "hermes": verdict}
    if note:
        c["note"] = note
    if mcp_local:
        c["mcpLocal"] = mcp_local
    cases.append(c)


case("plain swapExactIn on Base", BASE, calldata())
case("Base Builder Code suffix, once", BASE, calldata() + SFX)
case("Base Builder Code suffix, twice", BASE, calldata() + SFX + SFX)
case("Base Builder Code suffix on Optimism", OP, calldata() + SFX)
case("plain swapExactIn on Optimism", OP, calldata())
case("one trailing byte", BASE, calldata() + b"\x00")
case("one trailing zero word", BASE, calldata() + bytes(32))
case("a dirty recipient word", BASE, calldata()[:4 + 32 * 3] + b"\x01" + calldata()[4 + 32 * 3 + 1:])
case("another selector", BASE, bytes.fromhex("deadbeef") + calldata()[4:])
case("truncated by one byte", BASE, calldata()[:-1])
case("to is not the Router", BASE, calldata(), to=OTHER)
case("to is the Router in lower case", BASE, calldata(), to=bp.CHAINS[BASE]["router"].lower())
case("value 1 wei", BASE, calldata(), value="1")
case("value 0x0", BASE, calldata(), value="0x0")
case("amountIn one above", BASE, calldata(amt=AMT + 1))
case("amountIn one below", BASE, calldata(amt=AMT - 1))
case("recipient another address", BASE, calldata(to=OTHER))
case("recipient asked in checksum case", BASE, calldata(), want={"recipient": "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"})
case("recipient the zero address, asked and encoded", BASE, calldata(to=ZERO), want={"recipient": ZERO},
     mcp_local="the zero address burns the output; the MCP refuses it (same rule as build_swap). bp.verify_swap at this commit accepts it")
case("userMinOut one below the minimum", BASE, calldata(mn=MIN - 1))
case("userMinOut equal to the minimum", BASE, calldata(mn=MIN))
case("userMinOut above the minimum", BASE, calldata(mn=MIN + 1))
case("minimum 0 asked, 0 encoded", BASE, calldata(mn=0), want={"minOut": "0"})
case("minimum 0 asked, 1 encoded", BASE, calldata(mn=1), want={"minOut": "0"})
case("deadline now", BASE, calldata(dl=NOW))
case("deadline now + 1", BASE, calldata(dl=NOW + 1))
case("deadline now + 3600", BASE, calldata(dl=NOW + 3600))
case("deadline now + 3601", BASE, calldata(dl=NOW + 3601))
case("exact deadline asked, equal", BASE, calldata(dl=NOW + 120), want={"deadline": str(NOW + 120)})
case("exact deadline asked, one off", BASE, calldata(dl=NOW + 121), want={"deadline": str(NOW + 120)})
case("route starts in another token", BASE, calldata(r=route([hop(MID, USDC)])))
case("route ends in another token", BASE, calldata(r=route([hop(WETH, MID)])))
case("two hops that chain", BASE, calldata(r=route([hop(WETH, MID), hop(MID, USDC)])))
case("two hops that do not chain", BASE, calldata(r=route([hop(WETH, MID), hop(OTHER, USDC)])))
case("no hops", BASE, calldata(r=route([])))
case("a hop with no legs", BASE, calldata(r=route([hop(WETH, USDC, legs=[])])))
case("amountIn and recipient both wrong", BASE, calldata(amt=AMT + 1, to=OTHER))

commit = subprocess.run(["git", "-C", hermes, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
out = {
    "about": "swapExactIn calldata cases with the verdict of Hermes bp.verify_swap (independent oracle) at a fixed now",
    "generator": "scripts/fixtures/record-verify-vectors.py",
    "hermesCommit": commit,
    "now": NOW,
    "maxDeadlineSec": bp.MAX_DEADLINE_SEC,
    "routers": {str(k): bp.CHAINS[k]["router"] for k in (BASE, OP)},
    "baseBuilderSuffix": "0x" + SFX.hex(),
    "cases": cases,
}
print(json.dumps(out, indent=1))
