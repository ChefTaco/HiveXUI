import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StartByIntent } from './start-by-intent';

const installed = vi.hoisted(()=>new Set<string>());
vi.mock('../../lib/runtime', async original=>({
  ...(await original<typeof import('../../lib/runtime')>()), productInstalled:(key:string)=>installed.has(key)
}));
afterEach(()=>{installed.clear();vi.unstubAllGlobals();});
function select(intent:string){vi.stubGlobal('location',new URL('https://console.example.com/?page=hive&intent='+intent));}

describe('first-run intents',()=>{
  it('keeps the editable developer starter available on a core-only installation',()=>{
    select('build');
    const page=renderToStaticMarkup(<StartByIntent admin={false}/>);
    expect(page).toContain('Open the editable starter');
    expect(page).toContain('model endpoint');
  });
  it('preserves the run intent through setup for administrators and explains the required grant to other users',()=>{
    select('run');
    expect(renderToStaticMarkup(<StartByIntent admin/>)).toContain('intent=run');
    expect(renderToStaticMarkup(<StartByIntent admin={false}/>)).toContain('Ask an installation administrator');
    installed.add('magnus');
    expect(renderToStaticMarkup(<StartByIntent admin={false} rows={[{key:'magnus',name:'Magnus',state:'denied',message:'Forbidden'}]}/>)).toContain('lacks fleet access');
  });
  it('offers the sample to a user without Studio or without access to managed profiles',()=>{
    select('improve');installed.add('magnus');
    expect(renderToStaticMarkup(<StartByIntent admin={false}/>)).toContain('Try the release-brief exercise');
    installed.add('ardentstudio');
    const page=renderToStaticMarkup(<StartByIntent admin={false} rows={[{key:'ardentstudio',name:'Studio',state:'denied',message:'Forbidden'}]}/>);
    expect(page).toContain('Studio project and managed profile access');
  });
});
