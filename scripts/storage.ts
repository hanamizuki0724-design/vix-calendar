import { readFile, rename, writeFile } from 'node:fs/promises'
export const read = async <T>(file: string) => JSON.parse(await readFile(file, 'utf8')) as T
export const write = async (file: string, value: unknown) => {
  const text = JSON.stringify(value, null, 2) + '\n'
  if (await readFile(file, 'utf8') === text) return
  await writeFile(file + '.tmp', text, 'utf8')
  await rename(file + '.tmp', file)
}
export const snapshotPath = 'public/data/snapshot.json'
export const feedPath = 'state/feeds.json'
export const linePath = 'state/line.json'
