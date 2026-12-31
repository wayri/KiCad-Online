/* Revision-scoped assembly overlays. Never writes KiCad source. */
((root)=>{'use strict';
 const D=()=>root.KiCadDesignModel||(typeof require==='function'?require('./design-model.js'):null);
 function validate(config){return D().parseVariantConfig(JSON.stringify(config),'variants.json');}
 function apply(objects,config,id){
  const checked=validate(config),variant=checked.variants.find(v=>v.id===id),warnings=[];
  const rows=objects.map(o=>({...o,properties:{...o.properties}}));if(id==='default')return{objects:rows,warnings};if(!variant)throw Error('Unknown assembly variant.');
  for(const rule of variant.parts){const matches=rows.filter(o=>['symbol','footprint'].includes(o.kind)&&(!rule.path||o.path===rule.path)&&(rule.uuid?o.uuid===rule.uuid:o.reference===rule.reference));
   if(!matches.length){warnings.push('Unmatched part: '+(rule.reference||rule.uuid));continue;}
   if(new Set(matches.map(o=>o.path)).size>1||rule.uuid&&matches.length>1){warnings.push('Ambiguous part: '+(rule.reference||rule.uuid)+'; specify file and UUID.');continue;}
   for(const o of matches){Object.assign(o.properties,rule.properties||{});if(rule.populated!==undefined){o.populated=rule.populated;o.properties.DNP=rule.populated?'No':'Yes';}}
  }return{objects:rows,warnings};
 }
 function setPart(config,id,object,change){
  const next=structuredClone(config||{schemaVersion:1,variants:[]}),v=next.variants.find(v=>v.id===id);if(!v)throw Error('Choose an editable variant.');
  const key=o=>JSON.stringify([o.path,o.uuid?'uuid':'reference',o.uuid||o.reference]);const rule={path:object.path,...(object.uuid?{uuid:object.uuid}:{reference:object.reference}),...change};
  v.parts=v.parts.filter(r=>key(r)!==key(rule));if(change.populated!==undefined||Object.keys(change.properties||{}).length)v.parts.push(rule);return validate(next);
 }
 const API={validate,apply,setPart};root.KiCadVariantManager=API;if(typeof module==='object'&&module.exports)module.exports=API;
})(globalThis);
