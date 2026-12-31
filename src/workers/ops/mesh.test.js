// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeEach } from 'vitest'

// The two solver builds, each a mesher that traps with the panic message set for it
// (undefined: it solves), and the tile solve cut down to its call of the solver.
const solvers = vi.hoisted(() => {
  const build = (name) => {
    const state = { panic: undefined, calls: 0, resets: 0 }
    const api = {
      default: async () => {},
      last_panic: () => (state.trapped ? state.panic : ''),
      // The module anew: it knows of no panic.
      __wbg_reset_state: () => {
        state.resets++
        state.trapped = false
      },
      PoissonMesher: {
        build: () => {
          state.calls++
          if (state.panic !== undefined) {
            state.trapped = true
            throw new WebAssembly.RuntimeError('unreachable')
          }
          return { num_layers: () => 0, finish: () => name, stats: () => null, free: () => {} }
        },
      },
    }
    return { state, api }
  }
  return { b32: build('32-bit'), b64: build('64-bit'), memory64: true }
})

vi.mock('../../wasm/mesh/mesh.js', () => solvers.b32.api)
vi.mock('../../wasm/mesh-64/mesh.js', () => solvers.b64.api)
vi.mock('../../core/bigArray.js', () => ({ bigArrayCaps: () => ({ memory64: solvers.memory64 }) }))
vi.mock('../../core/products/meshTiles.js', () => ({ nodesPerSample: () => 5, poissonGrid: () => null }))
vi.mock('../../core/products/mesh.js', () => ({
  poissonHeapBytes: () => 2 ** 30,
  solveTileTask: (task, solve) => ({ part: { pos: null, idx: null }, out: solve(task) }),
}))

const { makeMeshOps } = await import('./mesh.js')
const { lowerQualityNeed } = await import('../../core/products/meshQuality.js')

const solve = () =>
  makeMeshOps().meshTile([{ task: { pos: new Float32Array(3), nrm: new Float32Array(3), depth: 10 } }], {
    emit: () => {},
  })

describe('a 32-bit mesh solver that runs out of memory', () => {
  beforeEach(() => {
    for (const s of [solvers.b32.state, solvers.b64.state])
      Object.assign(s, { panic: undefined, trapped: false, calls: 0, resets: 0 })
    solvers.memory64 = true
  })

  it.each([
    ['aborts without a message', ''],
    ['panics with capacity overflow', 'panicked at raw_vec.rs:28:5:\ncapacity overflow'],
  ])('solves again on the 64-bit one when it %s', async (_name, panic) => {
    solvers.b32.state.panic = panic
    const { result } = await solve()
    expect(result.out.bytes).toBe('64-bit')
  })

  it.each(['', 'capacity overflow', 'index out of bounds'])('starts the module afresh after "%s"', async (panic) => {
    solvers.b32.state.panic = panic
    solvers.b64.state.panic = panic
    await solve().catch(() => {})
    expect(solvers.b32.state.resets).toBe(1)
    expect(solvers.b64.state.resets).toBe(solvers.b64.state.calls)
  })

  it('does not repeat another panic on the 64-bit one', async () => {
    solvers.b32.state.panic = 'index out of bounds'
    await expect(solve()).rejects.toThrow('index out of bounds')
    expect(solvers.b64.state.calls).toBe(0)
  })

  it('asks for a lower quality without Memory64', async () => {
    solvers.memory64 = false
    solvers.b32.state.panic = 'capacity overflow'
    const err = await solve().catch((e) => e)
    // Still the trap, so the pool replaces the worker.
    expect(err).toBeInstanceOf(WebAssembly.RuntimeError)
    expect(lowerQualityNeed(err)).toEqual({ depth: 10 })
  })
})
