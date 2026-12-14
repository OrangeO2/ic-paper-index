import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(appRoot, 'dist', 'index.html')
const destination = path.resolve(appRoot, '..', 'index.html')
fs.copyFileSync(source, destination)
console.log(`Updated offline index: ${path.relative(appRoot, destination)}`)
