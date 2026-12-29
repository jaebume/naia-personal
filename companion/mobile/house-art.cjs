// Produce static images from the desktop's own SVG components. Only the
// trusted, bundled drawings are used. No layout data is rendered as markup.
const path=require('node:path');
module.exports=function houseArt(builder,avatar){
 const dir=path.resolve(avatar,'../../components/house');
 const out=builder.buildSync({
  stdin:{resolveDir:dir,loader:'tsx',contents:String.raw`
    import {renderToStaticMarkup as draw} from 'react-dom/server';
    import {StudyScene,LIGHTS} from './StudyScene';
    import {OfficeScene} from './OfficeScene';
    import {extraObjects} from './studio/Extras';
    import {Furnishing,objects} from './Furnishings';
    import {studioFrames} from './studio/StudioProps';
    const svg=s=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ').replace('<g><circle r="193"','<g transform="scale(1 .75)"><circle r="193"'));
    const backgrounds=Object.fromEntries(Object.keys(LIGHTS).map(light=>[light,svg(draw(<StudyScene id="vista" light={light}/>))]));
    const office=Object.fromEntries(Object.keys(LIGHTS).map(light=>[light,svg(draw(<OfficeScene id="studio" light={light}/>))]));
    // Detached SVG images cannot resolve gradients in the room behind them.
    const day=draw(<StudyScene id="decor" light="day"/>);
    const shared=day.match(/<(?:linear|radial)Gradient id="decor(?:jade|oak|aura)"[^>]*>.*?<\/(?:linear|radial)Gradient>/g);
    if(shared?.length!==3)throw Error('Missing shared furniture paints');
    const furniture=Object.fromEntries(Object.entries(objects).map(([kind,[label,width,height]])=>{
      const frames=studioFrames(kind);
      if(frames)return [kind,[label,width,height,...frames]];
      if(Object.hasOwn(extraObjects,kind)){
        const states=kind==='carpet'?[false]:[false,true];
        return [kind,[label,width,height,...states.map(alternate=>svg(draw(<Furnishing kind={kind} id="extra" alternate={alternate}/>)))]];
      }
      let body=draw(<Furnishing kind={kind} id="decor"/>);
      // The PC allows the teapot and steam to overflow. An <img> crops them.
      if(kind==='tea'){
        height=Math.max(height,258);
        body=body.replace(/viewBox="[^"]+"/,'viewBox="0 '+(305-height)+' 320 '+height+'"');
      }
      return [kind,[label,width,height,svg(body.replace('<defs>','<defs>'+shared.join('')))]];
    }));
    module.exports={backgrounds,office,furniture};
  `},platform:'node',format:'cjs',jsx:'automatic',bundle:true,write:false,
  loader:{'.webp':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}
 });
 const output={exports:{}};
 const localRequire=require('node:module').createRequire(path.join(dir,'room-illustrations.js'));
 new Function('module','exports','require',out.outputFiles[0].text)(output,output.exports,localRequire);
 return require('node:zlib').gzipSync(Buffer.from(JSON.stringify(output.exports)),{level:9}).toString('base64');
};
