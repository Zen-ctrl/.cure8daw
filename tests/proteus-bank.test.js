import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { findBank, localBankPath, parseBank, readBank } from '../src/plugins/banks.js'

// Synthetic TOC2 entries and inert payloads. No factory bank or plugin needed.
function bank(rows) {
  const end = 20 + rows.length * 78
  const bytes = Buffer.alloc(end + rows.length * 14)
  bytes.write('FORM')
  bytes.writeUInt32BE(bytes.length - 8, 4)
  bytes.write('E5B0TOC2', 8)
  bytes.writeUInt32BE(end - 20, 16)
  rows.forEach(([number, name, type = 'E5P1'], i) => {
    const pos = 20 + i * 78
    const payload = end + i * 14
    bytes.write(type, pos)
    bytes.writeUInt32BE(4, pos + 4)
    bytes.writeUInt32BE(payload, pos + 8)
    bytes.writeUInt16BE(number, pos + 12)
    bytes.write(name, pos + 14, 64, 'utf16le')
    bytes.write(type, payload)
    bytes.writeUInt32BE(6, payload + 4)
    bytes.writeUInt16BE(number, payload + 8)
  })
  return bytes
}

test('EXB uses object numbers across program and bank boundaries, even for a sparse index', () => {
  const file = bank([
    [16384, 'Bell'],
    [128, 'Écho  '],
    [0, 'Pad\0ignored'],
    [127, 'Bass'],
    [1, 'Key', 'E5SL'],
    [1024, 'E-MU Systems 2006'],
    [1023, 'Filter'],
  ])
  const expected = [
    { number: 0, name: 'Pad', msb: 0, lsb: 0, program: 0 },
    { number: 127, name: 'Bass', msb: 0, lsb: 0, program: 127 },
    { number: 128, name: 'Écho', msb: 0, lsb: 1, program: 0 },
    { number: 1023, name: 'Filter', msb: 0, lsb: 7, program: 127 },
    { number: 16384, name: 'Bell', msb: 1, lsb: 0, program: 0 },
  ]
  assert.deepEqual(parseBank(file), expected)
  const index = file.subarray(0, 20 + file.readUInt32BE(16))
  assert.deepEqual(parseBank(index, file.length), expected)
  assert.throws(() => parseBank(index), /invalid/i)
  assert.equal(parseBank(bank([[1024, 'Extra instrument']]))[0].number, 1024)
})

test('EXB rejects malformed, oversized, truncated or ambiguous directories', () => {
  const file = bank([[0, 'Pad']])
  assert.throws(() => parseBank(Buffer.alloc(19)), /invalid/i)
  assert.throws(() => parseBank(file.subarray(0, 97), file.length), /invalid/i)
  assert.throws(() => parseBank(bank([[0, 'Drum', 'E5SL']])), /no proteus/i)
  assert.throws(
    () =>
      parseBank(
        bank([
          [0, 'Bass'],
          [0, 'Bell'],
        ]),
      ),
    /invalid/i,
  )
  for (const [position, value] of [
    [0, 0],
    [4, 0],
    [8, 0],
    [12, 0],
    [16, 77],
    [16, 78 * 65537],
    [24, 1000],
    [28, 0],
    [28, file.length - 1],
  ]) {
    const corrupt = Buffer.from(file)
    corrupt.writeUInt32BE(value, position)
    assert.throws(() => parseBank(corrupt), /invalid/i)
  }
})

test('discovery handles nested .exb folders, missing companions and complete SamplePool directories', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'cure8-bank-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const key of ['ProgramFiles(x86)', 'ProgramFiles', 'ProgramW6432']) {
    const previous = process.env[key]
    process.env[key] = root
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  assert.equal(await findBank(), null)
  const name = 'Proteus X Composer v2.0.1'
  const folder = join(root, 'Creative Professional', 'E-MU Sound Central', name + '.exb')
  const path = join(folder, name + '.exb')
  const pool = join(folder, 'SamplePool')
  await mkdir(pool, { recursive: true })
  await writeFile(
    path,
    bank([
      [5, 'Bass'],
      [1, 'One', 'E5SL'],
      [1000, 'Two', 'E5SL'],
    ]),
  )
  await writeFile(join(pool, name + 'SL001.ebl'), 'test')
  await writeFile(join(pool, 'DifferentSL1000.ebl'), 'test')
  assert.deepEqual(await findBank(), {
    name,
    path,
    samples: false,
    presets: [{ number: 5, name: 'Bass', msb: 0, lsb: 0, program: 5 }],
  })
  await writeFile(join(pool, name + 'SL1000.ebl'), 'test')
  assert.equal((await readBank(path)).samples, true)
  assert.equal((await findBank()).samples, true)
  await assert.rejects(readBank(folder), /local/i)
  const alias = join(root, 'Alias')
  try {
    await symlink(folder, alias, process.platform === 'win32' ? 'junction' : 'dir')
  } catch (error) {
    if (error.code === 'EPERM') return t.diagnostic('Junction creation unavailable in this sandbox.')
    throw error
  }
  await assert.rejects(readBank(join(alias, name + '.exb')), /local/i)
})

test('bank selection rejects remote paths, non-files and other extensions', async () => {
  for (const path of [
    null,
    'test.exb',
    '//remote/share/bank.exb',
    '\\\\host\\share\\bank.exb',
    join(tmpdir(), 'x.dll'),
  ])
    await assert.rejects(readBank(path), /local/i)
  const zip = join(tmpdir(), 'factory.ZIP')
  assert.equal(localBankPath(zip, '.zip'), zip)
  if (process.platform === 'win32') {
    for (const path of ['C:\\NUL.exb', 'C:\\file:stream.exb', '\\\\.\\pipe\\a.exb', '\\\\?\\C:\\bank.exb'])
      assert.equal(localBankPath(path), null)
  }
})
