// Recipe photos as files on this computer. The online version keeps them in the data repository instead.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function filePhotos(folder) {
  const path = (name) => join(folder, `${name}.jpg`);
  return {
    get: (name) => readFile(path(name)).then((b) => b.toString('base64'), () => null),
    put: async (name, data) => { await mkdir(folder, { recursive: true }); await writeFile(path(name), Buffer.from(data, 'base64')); },
    remove: (name) => rm(path(name), { force: true }),
  };
}
