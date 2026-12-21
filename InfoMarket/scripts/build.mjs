import {readFile,readdir,mkdir,writeFile,rm,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
const assets={};
async function walk(dir){for(const ent of await readdir(dir,{withFileTypes:true})){const p=join(dir,ent.name);if(ent.isDirectory())await walk(p);else assets['/'+p.slice('public/'.length)]={body:await readFile(p,'utf8'),type:p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'};}}
await walk('public');
assets['/']=assets['/index.html'];
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
const worker=await readFile('worker/index.js','utf8');
await writeFile('dist/server/index.js','const ASSETS='+JSON.stringify(assets)+';\n'+worker);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
console.log('Embedded '+Object.keys(assets).length+' valid frontend paths into Worker');
