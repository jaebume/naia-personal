// Produce static images from the desktop's own SVG components. Only the
// trusted, bundled drawings are used. No layout data is rendered as markup.
const path=require('node:path');
module.exports=function houseArt(builder,avatar){
 const dir=path.resolve(avatar,'../../components/house');
 const out=builder.buildSync({
  stdin:{resolveDir:dir,loader:'tsx',contents:`
    import {renderToStaticMarkup as draw} from 'react-dom/server';
    import {StudyScene,LIGHTS} from './StudyScene';
    import {Furnishing,objects} from './Furnishings';
    const svg=s=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ').replace('<g><circle r="193"','<g transform="scale(1 .75)"><circle r="193"'));
    const backgrounds=Object.fromEntries(Object.keys(LIGHTS).map(light=>[light,svg(draw(<StudyScene id="vista" light={light}/>))]));
    const furniture=Object.fromEntries(Object.entries(objects).map(([kind,[label,width,height]])=>[kind,[label,width,height,svg(draw(<Furnishing kind={kind} id="decor"/>))]]));
    module.exports={backgrounds,furniture};
  `},platform:'node',format:'cjs',jsx:'automatic',bundle:true,write:false,
  define:{'process.env.NODE_ENV':'"production"'}
 });
 const output={exports:{}};
 const localRequire=require('node:module').createRequire(path.join(dir,'room-illustrations.js'));
 new Function('module','exports','require',out.outputFiles[0].text)(output,output.exports,localRequire);
 return require('node:zlib').gzipSync(Buffer.from(JSON.stringify(output.exports)),{level:9}).toString('base64');
};
