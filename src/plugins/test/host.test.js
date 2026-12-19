import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join,sep} from 'node:path'
import {stat,utimes} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {scanPlugins,inspectPlugin,renderPlugin} from '../index.js'

const dir=process.env.CURE8_FIXTURES
const mac=process.platform==='darwin'
const rate=48000
function sample(b,i,c=0) {return b.readInt16LE(44+i*4+2*c)}
function audio(float=false) {
  const b=Buffer.alloc(44+1131*4)
  b.write('RIFF'); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16); b.writeUInt16LE(float?3:1,20); b.writeUInt16LE(float?1:2,22)
  b.writeUInt32LE(rate,24); b.writeUInt32LE(rate*4,28); b.writeUInt16LE(4,32)
  b.writeUInt16LE(float?32:16,34); b.write('data',36); b.writeUInt32LE(b.length-44,40)
  for (let i=44;i<b.length;i+=4) {
    if (float) b.writeFloatLE(0.5,i)
    else {b.writeInt16LE(16384,i); b.writeInt16LE(-8192,i+2)}
  }
  return b
}

test('plug-in registry and isolated offline processing',{skip:!dir && 'Build the local test fixtures first'},async t=>{
  const scan=async path=>(await scanPlugins([path])).filter(p=>p.path.startsWith(dir+sep))
  const single=await scan(join(dir,mac?'Cure Test ③-0.vst3':'fixture2-0.dll'))
  assert.equal(single.length,1)
  const plugins=await scan(dir)
  assert.equal(plugins.length,mac?2:6)
  const expected = mac ? ['Cure Test ③-0.vst3','Cure Test ③-1.vst3'] :
    ['fixture2-0.dll','fixture2-1.dll','fixture2-x86-0.dll','fixture2-x86-1.dll',
    'fixture3-0.vst3',join('Keys ③.vst3','Contents','x86_64-win','fixture3-1.vst3')]
  assert.deepEqual(plugins.map(p=>p.path).sort(),expected.map(p=>join(dir,p)).sort())
  assert.ok(plugins.some(p=>p.id===single[0].id))
  await assert.rejects(inspectPlugin('unknown'),/select a local plug-in/)
  for(const p of plugins) {
    const synth=p.name.endsWith('-1')
    const v3=p.format==='VST3'
    const ctrl=v3?42:0
    await t.test(p.name+' '+p.format,async()=>{
      assert.equal(p.architecture,mac?process.arch:p.name.includes('x86')?'x86':'x64')
      if(mac) assert.equal(p.format,'VST3')
      const meta=await inspectPlugin(p.id)
      assert.equal(meta.name,v3?'Cure Test Three':'Cure Test Two')
      assert.equal(meta.instrument,synth)
      assert.equal(meta.editor,(mac || !v3) && synth)
      assert.deepEqual(meta.presets,['Half','Full'])
      assert.deepEqual(meta.parameters,[{id:ctrl,name:v3?'Lével':'Level',value:0.5,unit:''}])
      const params={[ctrl]:0.25}
      await assert.rejects(renderPlugin(p.id,{parameters:{[ctrl]:2},duration:.05}),/normalized/)
      if (synth) {
        const b=await renderPlugin(p.id,{notes:[{start:0.025,duration:0.05,pitch:64,velocity:1}],
          bpm:120,duration:.05,sampleRate:rate,parameters:params})
        assert.equal(b.length,44+2400*4)
        assert.equal(b.readUInt32LE(24),rate)
        for(const i of [0,599,1800,2399]) assert.equal(sample(b,i),0,'expected silence at frame '+i)
        for(const i of [600,1023,1024,1799]) assert.equal(sample(b,i),8192,'expected held note at frame '+i)
      } else {
        const b=await renderPlugin(p.id,{wav:audio(),parameters:params})
        assert.equal(b.length,44+1131*4)
        assert.equal(b.readUInt32LE(24),rate)
        assert.equal(sample(b,0),4096)
        assert.equal(sample(b,1130,1),-2048)
        assert.deepEqual(await renderPlugin(p.id,{wav:audio(),preset:1}),audio())
        const mono=await renderPlugin(p.id,{wav:audio(true),duration:.05})
        assert.equal(sample(mono,1130,1),8192)
        assert.equal(sample(mono,1131),0)
        await assert.rejects(renderPlugin(p.id,{wav:Buffer.alloc(8)}),/WAV/)
        await assert.rejects(renderPlugin(p.id,{wav:audio(),preset:2000}),/Unavailable/)
      }
    })
    if(!v3 && synth) {
      const options={duration:.05,sampleRate:rate,bpm:120,
        notes:[{start:0,duration:.05,pitch:64,velocity:1}]}
      const address={msb:127,lsb:0,program:39}
      const route={...options,channel:16,address}
      await t.test(p.architecture+' VST2 addresses precede notes in the first block',async()=>{
        const b=await renderPlugin(p.id,route)
        assert.equal(sample(b,0),16384)
        assert.equal(sample(b,1199),16384)
        assert.equal(sample(b,1200),0)
        const channelOnly=await renderPlugin(p.id,{...options,channel:10})
        assert.equal(sample(channelOnly,0),4096)
        assert.equal(sample(channelOnly,1200),0)
        await assert.rejects(renderPlugin(p.id,{...route,address:{...address,msb:0}}),/silent/i)
        for(const channel of [0,17,1.5,'1'])
          await assert.rejects(renderPlugin(p.id,{...route,channel}),/channel/i)
        for(const wrong of [{msb:0,lsb:0},{program:0},{...address,program:128},{...address,lsb:-1}])
          await assert.rejects(renderPlugin(p.id,{...route,address:wrong}),/bank|program/i)
        // Validate native arguments independently of broker validation. The
        // helper must reject these before opening any files or loading code.
        const exe=fileURLToPath(new URL('../bin/cure8host'+(p.architecture==='x86'?'32':'')+'.exe',import.meta.url))
        for (const args of [['17','0','0','0'],['1','1','-1','1'],['1','0','0','128'],['1x','1','1','1']]) {
          const res=spawnSync(exe,['VST2',p.path,'render',...args],{cwd:dir,encoding:'utf8',windowsHide:true})
          assert.equal(res.status,2)
          assert.match(res.stderr,/CURE8: .*?(MIDI|bank)/i)
        }
      })
      await t.test(p.architecture+' VST2 editor keeps state, handles cancel and discards silent takes',async()=>{
        const b=await renderPlugin(p.id,{...route,editor:true})
        assert.equal(sample(b,0),24576)
        assert.equal(sample(b,1199),24576)
        assert.equal(sample(b,1200),0)
        const manual=await renderPlugin(p.id,{...options,editor:true})
        assert.deepEqual(b,manual)
        await assert.rejects(renderPlugin(p.id,{...options,editor:true,parameters:{0:0}}),/canceled/i)
        await assert.rejects(renderPlugin(p.id,{...options,editor:true,parameters:{0:.125}}),/silent/i)
      })
    } else if(mac && synth) {
      await t.test('VST3 editor changes reach the same processor and cancel discards the request',async()=>{
        const options={duration:.05,sampleRate:rate,bpm:120,editor:true,
          notes:[{start:0,duration:.05,pitch:64,velocity:1}]}
        const b=await renderPlugin(p.id,{...options,parameters:{42:.25}})
        assert.equal(sample(b,0),24576)
        assert.equal(sample(b,1199),24576)
        assert.equal(sample(b,1200),0)
        await assert.rejects(renderPlugin(p.id,{...options,parameters:{42:0}}),/canceled/i)
        await assert.rejects(renderPlugin(p.id,{...options,notes:[]}),/silent/i)
      })
    } else if(mac) {
      await assert.rejects(renderPlugin(p.id,{wav:audio(),editor:true}),/does not provide/i)
    } else if(!v3) {
      await assert.rejects(renderPlugin(p.id,{wav:audio(),editor:true}),/does not provide an editor/i)
    } else {
      await assert.rejects(renderPlugin(p.id,{duration:.05,editor:true}),/VST2/i)
    }
  }
  await t.test('stale scans cannot authorize replaced plug-ins',async()=>{
    const p = single[0]
    const path = mac ? join(p.path,'Contents','MacOS','CureTest0') : p.path
    const s = await stat(path)
    try {
      await utimes(path,s.atime,new Date(s.mtimeMs+5000))
      await assert.rejects(inspectPlugin(p.id),/changed/)
    } finally {
      await utimes(path,s.atime,s.mtime)
    }
  })
})
