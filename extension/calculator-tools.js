/* Offline scalar engineering equations. Units and model limits are part of each tool. */
(function(root){'use strict';
 const num=(v,name,minimum=0,strict=false)=>{if(typeof v==='string'&&!v.trim())throw Error(name+' is required.');if(typeof v!=='number'&&typeof v!=='string')throw Error(name+' must be a number.');const n=Number(v);if(!Number.isFinite(n)||n<minimum||strict&&n===minimum)throw Error(name+' must be finite and '+(strict?'greater than ':'at least ')+minimum+'.');return n;};
 const positive=(v,n)=>num(v,n,0,true),nonnegative=(v,n)=>num(v,n);
 const checked=o=>{for(const v of Object.values(o))if(typeof v==='number'&&!Number.isFinite(v))throw Error('Inputs exceed the numerical range.');return o;};
 function ohm(p){const r=positive(p.resistance,'Resistance');let v,i;if(p.mode==='current'){i=nonnegative(p.current,'Current');v=i*r;}else if(p.mode==='voltage'){v=nonnegative(p.voltage,'Voltage');i=v/r;}else throw Error('Select voltage or current mode.');return checked({voltage:v,current:i,resistance:r,power:v*i});}
 function divider(p){const vin=nonnegative(p.voltage,'Input voltage'),top=positive(p.top,'Top resistor'),bottom=positive(p.bottom,'Bottom resistor');let effective=bottom;if(p.load!==undefined&&p.load!==''){const load=positive(p.load,'Load resistor');effective=positive(1/(1/bottom+1/load),'Effective load');}const total=positive(top+effective,'Total resistance'),output=vin*(effective/total),current=vin/total;return checked({output,inputCurrent:current,topPower:current*current*top,bottomPower:output*output/bottom});}
 function regulator(p){const reference=positive(p.reference,'Reference voltage'),r1=positive(p.r1,'R1'),r2=positive(p.r2,'R2'),adjust=nonnegative(p.adjust,'Adjust current');return checked({output:reference*(1+r2/r1)+adjust*r2,dividerCurrent:reference/r1});}
 function led(p){const supply=positive(p.supply,'Supply voltage'),forward=positive(p.forward,'LED forward voltage'),current=positive(p.current,'LED current');if(supply<=forward)throw Error('Supply voltage must exceed LED forward voltage.');return checked({resistance:(supply-forward)/current,power:(supply-forward)*current});}
 const copperResistance=(lengthMm,widthMm,thicknessUm)=>1.72e-2*lengthMm/(widthMm*thicknessUm);
 function trace(p){
  const length=nonnegative(p.length,'Trace length'),width=positive(p.width,'Trace width'),thickness=positive(p.thickness,'Copper thickness'),current=nonnegative(p.current,'Current');
  const resistance=copperResistance(length,width,thickness);
  return checked({resistance,voltageDrop:current*resistance,power:current*current*resistance});
 }
 function track(p){const current=positive(p.current,'Current'),rise=positive(p.rise,'Temperature rise'),thickness=positive(p.thickness,'Copper thickness'),length=nonnegative(p.length,'Trace length');if(!['outer','inner'].includes(p.layer))throw Error('Select outer or inner copper.');const k=p.layer==='inner'?.024:.048,areaMil=Math.pow(current/(k*Math.pow(rise,.44)),1/.725),width=areaMil/(thickness/25.4)*.0254,resistance=copperResistance(length,width,thickness);return checked({width,widthMil:width/.0254,resistance,voltageDrop:current*resistance,power:current*current*resistance});}
 function via(p){const hole=positive(p.hole,'Finished hole diameter')/1000,plating=positive(p.plating,'Plating thickness')/1e6,length=positive(p.length,'Via length')/1000,current=nonnegative(p.current,'Current'),area=positive(Math.PI*(hole+plating)*plating,'Barrel area'),resistance=1.72e-8*length/area;return checked({resistance,voltageDrop:current*resistance,power:current*current*resistance});}
 const digits=['black','brown','red','orange','yellow','green','blue','violet','gray','white'],multipliers={black:1,brown:10,red:100,orange:1000,yellow:1e4,green:1e5,blue:1e6,violet:1e7,gray:1e8,white:1e9,gold:.1,silver:.01},tolerances={brown:1,red:2,green:.5,blue:.25,violet:.1,gray:.05,gold:5,silver:10,none:20};
 function color(p){const bands=Array.isArray(p.bands)?p.bands:String(p.bands||'').toLowerCase().trim().split(/[\s,]+/);if(![4,5].includes(bands.length))throw Error('Enter four or five color bands.');let significant=0;for(const band of bands.slice(0,-2)){const d=digits.indexOf(band);if(d<0)throw Error('Significant bands must be black through white.');significant=significant*10+d;}const mult=multipliers[bands.at(-2)],tolerance=tolerances[bands.at(-1)];if(mult===undefined||tolerance===undefined)throw Error('Invalid multiplier or tolerance color.');const resistance=significant*mult;return checked({resistance,tolerance,minimum:resistance*(1-tolerance/100),maximum:resistance*(1+tolerance/100)});}
 function wavelength(p){const frequency=positive(p.frequency,'Frequency'),er=num(p.er,'Relative permittivity',1);return checked({wavelength:299792458/frequency/Math.sqrt(er),period:1/frequency,velocity:299792458/Math.sqrt(er)});}
 const lengths={mm:1,mil:.0254,in:25.4,um:.001,m:1000};
 function length(p){if(!Object.hasOwn(lengths,p.from)||!Object.hasOwn(lengths,p.to))throw Error('Unsupported length unit.');return checked({length:nonnegative(p.value,'Length')*lengths[p.from]/lengths[p.to]});}
 const signed=(v,name)=>num(v,name,-Number.MAX_VALUE);
 function rc(p){if(!['lowpass','highpass'].includes(p.mode))throw Error('Select lowpass or highpass mode.');const r=positive(p.resistance,'Resistance'),c=positive(p.capacitance,'Capacitance'),f=positive(p.frequency,'Frequency'),t=nonnegative(p.time,'Time'),v=nonnegative(p.voltage,'Step voltage'),tau=positive(r*c,'Time constant'),x=positive(2*Math.PI*f*tau,'Frequency ratio'),low=p.mode==='lowpass',magnitude=low?1/Math.hypot(1,x):x/Math.hypot(1,x);return checked({cutoff:positive(1/positive(2*Math.PI*tau,'Cutoff denominator'),'Cutoff frequency'),tau,magnitude,gainDb:20*Math.log10(positive(magnitude,'Magnitude')),phase:(low?-Math.atan(x):Math.atan(1/x))*180/Math.PI,stepOutput:v*(low?-Math.expm1(-t/tau):Math.exp(-t/tau))});}
 function rlc(p){const r=positive(p.resistance,'Resistance'),l=positive(p.inductance,'Inductance'),c=positive(p.capacitance,'Capacitance'),f=positive(p.frequency,'Frequency'),w=positive(2*Math.PI*f,'Angular frequency'),resonance=positive(1/(2*Math.PI*Math.sqrt(positive(l*c,'LC product'))),'Resonance'),reactance=positive(w*l,'Inductive reactance')-1/positive(w*c,'Capacitive denominator'),impedance=Math.hypot(r,reactance);return checked({resonance,q:2*Math.PI*resonance*l/r,bandwidth:r/positive(2*Math.PI*l,'Bandwidth denominator'),reactance,impedance,currentPerVolt:1/impedance});}
 function timer555(p){const a=positive(p.r1,'R1'),b=positive(p.r2,'R2'),c=positive(p.capacitance,'Capacitance'),highTime=positive(Math.LN2*(a+b)*c,'High time'),lowTime=positive(Math.LN2*b*c,'Low time'),period=positive(highTime+lowTime,'Period');return checked({highTime,lowTime,period,frequency:1/period,duty:100*highTime/period});}
 function opamp(p){const input=signed(p.input,'Input voltage'),r1=positive(p.r1,'R1'),r2=positive(p.r2,'R2');if(!['inverting','noninverting'].includes(p.mode))throw Error('Select inverting or noninverting mode.');const gain=p.mode==='inverting'?-r2/r1:1+r2/r1;return checked({gain,output:gain*input});}
 function powerInputs(p){return {vin:positive(p.input,'Input voltage'),vout:positive(p.output,'Output voltage'),f:positive(p.frequency,'Switching frequency'),l:positive(p.inductance,'Inductance'),c:positive(p.capacitance,'Capacitance'),i:positive(p.current,'Load current')};}
 function buck(p){const {vin,vout,f,l,c,i}=powerInputs(p);if(vout>=vin)throw Error('Buck output must be below input voltage.');const duty=vout/vin,rippleCurrent=(vin-vout)*duty/positive(f*l,'Frequency × inductance'),criticalCurrent=rippleCurrent/2;if(i<=criticalCurrent)throw Error('Load current must exceed the critical current for continuous conduction.');return checked({duty,rippleCurrent,minCurrent:i-criticalCurrent,maxCurrent:i+criticalCurrent,rippleVoltage:rippleCurrent/positive(8*f*c,'Capacitor ripple denominator'),criticalCurrent});}
 function boost(p){const {vin,vout,f,l,c,i}=powerInputs(p);if(vout<=vin)throw Error('Boost output must exceed input voltage.');const duty=1-vin/vout,averageCurrent=i/(1-duty),rippleCurrent=vin*duty/positive(f*l,'Frequency × inductance'),criticalCurrent=rippleCurrent*(1-duty)/2;if(i<=criticalCurrent)throw Error('Load current must exceed the critical current for continuous conduction.');return checked({duty,averageCurrent,rippleCurrent,minCurrent:averageCurrent-rippleCurrent/2,maxCurrent:averageCurrent+rippleCurrent/2,rippleVoltage:i*duty/positive(f*c,'Capacitor ripple denominator'),criticalCurrent});}
 function reactance(p){const f=positive(p.frequency,'Frequency');if(!['inductor','capacitor'].includes(p.mode))throw Error('Select inductor or capacitor mode.');const inductive=p.mode==='inductor',value=inductive?positive(2*Math.PI*f*positive(p.inductance,'Inductance'),'Inductive reactance'):-positive(1/positive(2*Math.PI*f*positive(p.capacitance,'Capacitance'),'Capacitive denominator'),'Capacitive reactance');return checked({reactance:value,impedance:Math.abs(value),phase:inductive?90:-90});}
 function noise(p){const r=positive(p.resistance,'Resistance'),t=nonnegative(p.temperature,'Temperature'),b=nonnegative(p.bandwidth,'Bandwidth'),density=Math.sqrt(4*1.380649e-23*t*r);return checked({density,voltage:density*Math.sqrt(b),power:1.380649e-23*t*b});}
 function microstrip(p){
  const w=positive(p.width,'Trace width'),h=positive(p.height,'Dielectric height'),t=positive(p.thickness,'Copper thickness')/1000,er=num(p.er,'Relative permittivity',1),tanD=nonnegative(p.lossTangent,'Loss tangent'),f=positive(p.frequency,'Frequency'),len=nonnegative(p.length,'Trace length');
  if(!['microstrip','stripline'].includes(p.topology))throw Error('Select microstrip or stripline topology.');
  const ratio=w/h,nt=t/h;
  if(ratio>10||nt>=1)throw Error('Trace geometry outside Hammerstad-Jensen / stripline model limits (w/h <= 10, t < h).');
  let z0,erEff;
  if(p.topology==='stripline'){
   const exp=2/(1+2*nt*(1-nt)/3),corr=Math.pow(nt/(2-nt),2)+Math.pow(.0796*nt/(ratio+1.1*nt),exp),edge=nt*(1-Math.log(corr)/2)/(Math.PI*(1-nt)),fac=4/(Math.PI*(w/(h-t)+edge));
   z0=30*Math.log1p(fac*(2*fac+Math.hypot(2*fac,Math.sqrt(6.27))))/Math.sqrt(er);erEff=er;
  }else{
   if(ratio<.1)throw Error('Microstrip w/h must be at least 0.1.');
   const airZ=r=>120*Math.PI/(r+1.393+.667*Math.log(r+1.444));
   const dw=nt*Math.log1p(4*Math.E*Math.pow(Math.tanh(Math.sqrt(6.517*ratio)),2)/nt)/Math.PI;
   const we=ratio+dw*(1+1/Math.cosh(Math.sqrt(er-1)))/2,za=airZ(we),nc=.02*Math.pow(Math.max(0,1-we),2);
   erEff=((er+1)/2+(er-1)*(1/(2*Math.sqrt(1+12/we))+nc))*Math.pow(airZ(ratio+dw)/za,2);
   z0=za/Math.sqrt(erEff);
  }
  const c=299792458,delayPsPerMm=1e9*Math.sqrt(erEff)/c,delayPs=delayPsPerMm*len;
  const lNhPerMm=z0*delayPsPerMm/1000,cPfPerMm=delayPsPerMm/z0;
  const deltaM=Math.sqrt(1.72e-8/(Math.PI*4e-7*Math.PI*f)),skinDepthUm=deltaM*1e6;
  const rDc=copperResistance(len,w,t*1000),rSkin=1.72e-5*len/(2*(w+t)*(deltaM*1e3)),rAc=Math.hypot(rDc,rSkin);
  const conductorLossDb=8.685889638*rAc/(2*z0),dielectricLossDb=8.685889638*(Math.PI*f*Math.sqrt(erEff)/c)*tanD*(len*1e-3);
  return checked({impedance:z0,erEff,delayPsPerMm,delayPs,inductanceNhPerMm:lNhPerMm,capacitancePfPerMm:cPfPerMm,skinDepthUm,totalLossDb:conductorLossDb+dielectricLossDb});
 }
 function diffpair(p){
  const single=microstrip({...p,length:1,lossTangent:0,frequency:1e9});
  const w=positive(p.width,'Trace width'),h=positive(p.height,'Dielectric height'),gap=positive(p.gap,'Pair spacing');
  const k=p.topology==='stripline'?Math.min(.95,.62*Math.exp(-1.25*(gap/h))):.48*Math.exp(-.96*(gap/h));
  const zDiff=2*single.impedance*(1-k),zOdd=zDiff/2,zEven=single.impedance*single.impedance/zOdd;
  const coupling=100*(zEven-zOdd)/(zEven+zOdd);
  return checked({zDiff,zOdd,zEven,zSingle:single.impedance,coupling,delayPsPerMm:single.delayPsPerMm});
 }
 function pdn(p){
  const v=positive(p.voltage,'Rail voltage'),ripplePct=positive(p.ripplePct,'Allowed ripple %'),di=positive(p.stepCurrent,'Max transient current');
  const c=positive(p.capacitance,'Capacitor value'),esl=positive(p.esl,'Capacitor ESL')*1e-9,esr=nonnegative(p.esr,'Capacitor ESR'),count=positive(p.count,'Parallel capacitor count'),f=positive(p.frequency,'Probe frequency');
  const zTarget=(v*(ripplePct/100))/di,srf=1/(2*Math.PI*Math.sqrt(c*esl));
  const w=2*Math.PI*f,x=w*esl-1/(w*c),zSingle=Math.hypot(esr,x),zBank=zSingle/count;
  return checked({zTarget,srf,zBank,esrBank:esr/count,eslBankNh:(esl*1e9)/count});
 }
 function clearance(p){
  const v=nonnegative(p.voltage,'Peak working voltage');
  // IPC-2221B Table 6-1 piecewise clearance in mm.
  const tables={
   internal:[[15,.05],[30,.05],[50,.1],[100,.1],[150,.2],[170,.2],[250,.2],[300,.2],[500,.25]],
   external_uncoated:[[15,.1],[30,.1],[50,.6],[100,.6],[150,.6],[170,1.25],[250,1.25],[300,1.25],[500,2.5]],
   external_coated:[[15,.05],[30,.05],[50,.13],[100,.13],[150,.4],[170,.4],[250,.4],[300,.4],[500,.8]],
   external_conformal:[[15,.13],[30,.13],[50,.13],[100,.13],[150,.4],[170,.4],[250,.4],[300,.4],[500,.8]]
  };
  const slopes={internal:.0025,external_uncoated:.005,external_coated:.00305,external_conformal:.00305};
  if(!Object.hasOwn(tables,p.layerClass))throw Error('Select a valid IPC-2221B layer class.');
  const rows=tables[p.layerClass];
  let mm=rows.at(-1)[1]+(v-500)*slopes[p.layerClass];
  for(const [vmax,val]of rows)if(v<=vmax){mm=val;break;}
  return checked({clearanceMm:mm,clearanceMil:mm/.0254});
 }
 function thermal(p){
  const power=nonnegative(p.power,'Power dissipation'),ta=signed(p.ambient,'Ambient temperature'),rjc=nonnegative(p.rjc,'Junction-to-case RθJC'),rcs=nonnegative(p.rcs,'Interface RθCS'),rsa=nonnegative(p.rsa,'Heatsink-to-ambient RθSA'),tjMax=signed(p.tjMax,'Max junction temperature');
  const rTotal=rjc+rcs+rsa,tc=ta+power*(rcs+rsa),tj=ta+power*rTotal,margin=tjMax-tj;
  const maxRsa=power>0?(tjMax-ta)/power-rjc-rcs:Infinity;
  return checked({tj,tc,rTotal,margin,maxRsa:Number.isFinite(maxRsa)?maxRsa:999999});
 }
 const api={ohm,divider,regulator,led,track,trace,via,color,wavelength,length,rc,rlc,timer555,opamp,buck,boost,reactance,noise,microstrip,diffpair,pdn,clearance,thermal,digits};root.KiCadCalculatorTools=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis==='object'?globalThis:this);
