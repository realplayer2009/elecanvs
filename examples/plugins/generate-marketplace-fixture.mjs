import { mkdir, writeFile } from 'node:fs/promises'
import { DOMAIN_TEMPLATES } from '@elecanvs/ir'
import { hashMarketplacePackage } from '@elecanvs/symbols/marketplace'

const id = 'community-demo-pack'
const content = {
  format: 'elecanvs-marketplace-package',
  formatVersion: 1,
  id,
  version: '1.0.0',
  symbols: [
    {
      id: 'community_sensor',
      name: 'Community sensor',
      nameEn: 'Community sensor',
      defaultTagPrefix: 'B',
      category: '传感器',
      domain: 'hybrid',
      standard: 'CUSTOM',
      width: 32,
      height: 32,
      accent: '#0f172a',
      svgBody:
        '<rect x="8" y="8" width="16" height="16" fill="none" stroke="#0f172a"/><line x1="0" y1="16" x2="8" y2="16" stroke="#0f172a"/>',
      ports: [{ id: 'p1', label: 'OUT', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
    },
  ],
  templates: [
    {
      key: 'community-demo-cell',
      title: 'Community demo cell',
      document: DOMAIN_TEMPLATES[0].build('Community demo cell'),
    },
  ],
}
const index = {
  format: 'elecanvs-marketplace-index',
  formatVersion: 1,
  name: 'elecanvs demo community index',
  packages: [
    {
      id,
      version: '1.0.0',
      name: 'Community demo pack',
      description: 'One local custom symbol and one validated IR template',
      author: 'elecanvs community',
      license: 'MIT',
      source: { kind: 'inline' },
      sha256: hashMarketplacePackage(content),
      entries: [
        { kind: 'symbol', id: 'community_sensor' },
        { kind: 'template', id: 'community-demo-cell' },
      ],
    },
  ],
}
await mkdir(new URL('./marketplace/', import.meta.url), { recursive: true })
await writeFile(
  new URL('./marketplace/community-pack.json', import.meta.url),
  JSON.stringify(content, null, 2) + '\n',
)
await writeFile(
  new URL('./marketplace/index.json', import.meta.url),
  JSON.stringify(index, null, 2) + '\n',
)
console.log(`Fixture sha256: ${index.packages[0].sha256}`)
