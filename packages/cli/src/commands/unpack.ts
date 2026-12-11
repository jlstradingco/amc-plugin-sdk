import { Command } from 'commander'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  archiveEntryProblems,
  archiveFileSizeProblem,
  openArchive,
  readMember,
  type OpenedArchive
} from '../lib/archive.js'
import { fail } from '../lib/output.js'

function defaultUnpackDir(archivePath: string): string {
  return path.join(path.dirname(archivePath), `${path.basename(archivePath, path.extname(archivePath))}-unpacked`)
}

function staysWithin(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

function emptyOrMissingDir(dir: string): boolean {
  if (!fs.existsSync(dir)) return true
  const info = fs.lstatSync(dir)
  return info.isDirectory() && !info.isSymbolicLink() && fs.readdirSync(dir).length === 0
}

export const unpackCommand = new Command('unpack')
  .description('Extract a .amcplugin into a new or empty directory, refusing anything unsafe')
  .argument('<file>', 'The .amcplugin file to unpack')
  .option('--out <dir>', 'Where to write (default <archive>-unpacked beside the archive)')
  .action(async (file: string, opts: { out?: string }) => {
    const archivePath = path.resolve(file)
    if (!fs.existsSync(archivePath)) {
      fail(`unpack: no such file at ${archivePath}`)
      process.exitCode = 1
      return
    }
    const oversized = archiveFileSizeProblem(archivePath)
    if (oversized) {
      fail(`unpack: ${oversized} — refusing to read it.`)
      process.exitCode = 1
      return
    }
    const out = path.resolve(opts.out && opts.out.length > 0 ? opts.out : defaultUnpackDir(archivePath))

    let opened: OpenedArchive
    try {
      opened = openArchive(archivePath)
    } catch (err) {
      fail(`unpack: ${(err as Error).message}`)
      process.exitCode = 1
      return
    }

    const problems = archiveEntryProblems(opened.entries, 'package')
    if (problems.length) {
      for (const problem of problems) console.error(`  - ${problem}`)
      fail('unpack: refusing this package.')
      process.exitCode = 1
      return
    }
    if (!opened.entries.some((entry) => entry.name === 'manifest.json')) {
      fail('unpack: the package has no manifest.json at its root — this is not a plugin package.')
      process.exitCode = 1
      return
    }
    if (!emptyOrMissingDir(out)) {
      fail(`unpack: ${out} is not empty or is not a directory — point --out at a new or empty directory.`)
      process.exitCode = 1
      return
    }

    const staging = fs.mkdtempSync(path.join(path.dirname(out), '.amc-unpack-'))
    let written = 0
    let bytes = 0
    try {
      for (const entry of opened.entries) {
        if (entry.name.endsWith('/')) continue
        let data: Buffer
        try {
          data = readMember(opened.buf, entry, entry.uncompressedSize)
        } catch (err) {
          throw new Error(`member "${entry.name}" cannot be read within the ${entry.uncompressedSize} bytes it declares — ${(err as Error).message}`)
        }
        const target = path.join(staging, entry.name)
        if (!staysWithin(staging, target)) {
          throw new Error(`member "${entry.name}" would escape the destination folder`)
        }
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, data, { mode: 0o644 })
        bytes += data.length
        written++
      }
      if (fs.existsSync(out)) fs.rmdirSync(out)
      fs.renameSync(staging, out)
    } catch (err) {
      fs.rmSync(staging, { recursive: true, force: true })
      fail(`unpack: ${(err as Error).message}. Nothing was written.`)
      process.exitCode = 1
      return
    }
    process.stdout.write(`Unpacked ${written} file(s), ${bytes} bytes, into ${out}\n`)
    process.exitCode = 0
  })
