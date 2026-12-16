// Arma la carpeta instalable del servidor compilado: dist sin mapas ni tipos, el esquema de
// datos y un package.json con las versiones exactas con las que se compiló.
import fs from 'node:fs';
import path from 'node:path';

const [destino, version] = process.argv.slice(2);
if (!destino || !version) throw new Error('Uso: armar-servidor.mjs <destino> <version>');

const api = path.resolve(import.meta.dirname, '../../apps/api');
const origen = JSON.parse(fs.readFileSync(path.join(api, 'package.json'), 'utf8'));
const exacta = (dep) =>
  JSON.parse(fs.readFileSync(path.join(api, 'node_modules', dep, 'package.json'), 'utf8')).version;

fs.cpSync(path.join(api, 'dist'), path.join(destino, 'dist'), {
  recursive: true,
  filter: (f) => !/\.(map|d\.ts|tsbuildinfo)$/.test(f) && !/\.spec\.js$/.test(f),
});
fs.mkdirSync(path.join(destino, 'prisma'), { recursive: true });
fs.copyFileSync(path.join(api, 'prisma/schema.prisma'), path.join(destino, 'prisma/schema.prisma'));

const deps = [...Object.keys(origen.dependencies), 'prisma'].sort();
fs.writeFileSync(
  path.join(destino, 'package.json'),
  JSON.stringify(
    {
      name: 'verbia-servidor',
      version,
      description: 'VerbIA - Plataforma Conversacional Inteligente (servidor)',
      author: 'Intersoft SA',
      private: true,
      license: 'UNLICENSED',
      scripts: {
        postinstall: 'prisma generate',
        'crear-tablas': 'prisma db push',
        start: 'node dist/main.js',
      },
      dependencies: Object.fromEntries(deps.map((d) => [d, exacta(d)])),
    },
    null,
    2,
  ) + '\n',
);
