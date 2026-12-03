/* Bounded planar coverage estimate from the same saved primitives as Layout. */
((root) => {
  'use strict';

  const maxRasterSide = 1536;
  const maxVertices = 4000000;
  const tau = Math.PI * 2;

  // KiCad endpoints are saved on a nanometre grid. This also absorbs roundoff
  // from transformed footprint graphics when joining Edge.Cuts.
  const pointKey = ({x,y}) => Math.round(x * 1e6) + ',' + Math.round(y * 1e6);

  function circle(path, {x,y,r}) {
    path.moveTo(x+r,y);
    path.arc(x,y,r,0,tau);
    path.closePath();
  }

  function polygon(path, shape, closed) {
    const coordinates = shape.zoneCoordinates;
    if (coordinates) {
      path.moveTo(coordinates[0],coordinates[1]);
      for (let i=2;i<coordinates.length;i+=2) path.lineTo(coordinates[i],coordinates[i+1]);
    } else {
      const points = shape.points;
      path.moveTo(points[0].x,points[0].y);
      for (let i=1;i<points.length;i++) path.lineTo(points[i].x,points[i].y);
    }
    if (closed) path.closePath();
  }

  function boardOutline(edges) {
    const path = new Path2D(), joints = new Map(), runs = [];
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    function include({x,y}, offset=0) {
      minX=Math.min(minX,x-offset); minY=Math.min(minY,y-offset);
      maxX=Math.max(maxX,x+offset); maxY=Math.max(maxY,y+offset);
    }
    for (const edge of edges) {
      if (edge.type==='circle' && edge.r>0) {
        include(edge,edge.r);
        circle(path,edge);
      } else if (edge.type==='polygon' && edge.points.length>=3) {
        for (const point of edge.points) include(point);
        polygon(path,edge,true);
      } else if (edge.type==='line' || edge.type==='arc') {
        const [start,end]=edge.type==='line'?edge.points:[edge.start,edge.end];
        const arc=edge.type==='arc'?root.KiCadOwnedCanvas.arcThrough(start,edge.mid,end):null;
        if (edge.type==='arc' && !arc) return null;
        include(start);
        include(end);
        if (arc) {
          const delta = angle => arc.ccw ? (arc.start-angle+tau)%tau : (angle-arc.start+tau)%tau;
          for (const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5]) {
            if (delta(angle)<=delta(arc.end)) include({
              x:arc.x+arc.r*Math.cos(angle),y:arc.y+arc.r*Math.sin(angle),
            });
          }
        }
        const from=pointKey(start), to=pointKey(end);
        if (from===to) return null;
        const run={start,end,from,to,arc,used:false};
        runs.push(run);
        for (const key of [from,to]) {
          if (!joints.has(key)) joints.set(key,[]);
          joints.get(key).push(run);
        }
      } else return null;
    }
    if ([...joints.values()].some(list=>list.length!==2)) return null;
    for (const seed of runs) {
      if (seed.used) continue;
      let key=seed.from;
      path.moveTo(seed.start.x,seed.start.y);
      do {
        const run=joints.get(key).find(part=>!part.used);
        if (!run) return null;
        run.used=true;
        const forward=run.from===key;
        const next=forward?run.end:run.start;
        if (run.arc) {
          const {x,y,r,start,end,ccw}=run.arc;
          path.arc(x,y,r,forward?start:end,forward?end:start,forward?ccw:!ccw);
        } else path.lineTo(next.x,next.y);
        key=forward?run.to:run.from;
      } while (key!==seed.from);
      path.closePath();
    }
    return maxX>minX && maxY>minY ? {path,minX,minY,maxX,maxY} : null;
  }

  function context(width,height) {
    const canvas = document.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    return canvas.getContext('2d',{willReadFrequently:true});
  }

  function sampledPixels(ctx,width,height) {
    const data=ctx.getImageData(0,0,width,height).data;
    let alpha=0;
    for (let i=3;i<data.length;i+=4) alpha+=data[i];
    return alpha/255;
  }

  function drawCopper(ctx,shape) {
    const path=new Path2D();
    if (shape.type==='arc') {
      const arc=root.KiCadOwnedCanvas.arcThrough(shape.start,shape.mid,shape.end);
      if (!arc) return false;
      path.arc(arc.x,arc.y,arc.r,arc.start,arc.end,arc.ccw);
    } else if (shape.r>0) circle(path,shape);
    else if (shape.zoneCoordinates?.length>=6 || shape.points?.length>=2) {
      polygon(path,shape,shape.type!=='line');
    } else return false;

    if (shape.fill || shape.type==='pad') ctx.fill(path,shape.kind==='zone'?'evenodd':'nonzero');
    if (!shape.fill || shape.stroke!==false && !['pad','via','drill'].includes(shape.kind)) {
      const width=shape.kind==='track' || shape.kind==='arc' ? shape.savedTrackWidthMm : shape.width;
      if (width>0) {
        ctx.lineWidth=width;
        ctx.stroke(path);
      } else if (!shape.fill) return false;
    }
    return true;
  }

  async function measure(design) {
    const unavailable=message=>({message});
    if (!design?.primitives || design.unsupportedCoverageEdges) {
      return unavailable('Copper coverage needs supported, closed Edge.Cuts geometry.');
    }
    const layers=new Map(design.layers.filter(layer=>layer.endsWith('.Cu')).map(layer=>[layer,[]]));
    const edges=[], padDrills=new Map();
    let vertices=0;
    for (const primitive of design.primitives) {
      if (primitive.layer==='Edge.Cuts') edges.push(primitive);
      const layer=layers.get(primitive.layer);
      if (layer && !['zone-outline','footprint-hit'].includes(primitive.kind) && primitive.padType!=='np_thru_hole') {
        if (primitive.hole && primitive.objectCategory==='pads') {
          // Through drills remove copper through the entire board, even where
          // the pad land exists on only some layers.
          const key=primitive.r>0?[primitive.x,primitive.y,primitive.r].join(','):
            JSON.stringify(primitive.points);
          padDrills.set(key,primitive);
        } else layer.push(primitive);
        vertices+=primitive.zoneCoordinates ? primitive.zoneCoordinates.length/2 : primitive.points?.length || 8;
      }
      if (vertices>maxVertices) return unavailable('Saved copper exceeds the coverage geometry limit.');
    }
    const outline=boardOutline(edges);
    if (!outline || !layers.size) return unavailable('Copper coverage needs a closed Edge.Cuts outline and saved copper layers.');

    const spanX=outline.maxX-outline.minX,spanY=outline.maxY-outline.minY;
    const scale=(maxRasterSide-2)/Math.max(spanX,spanY);
    const width=Math.ceil(spanX*scale)+2,height=Math.ceil(spanY*scale)+2;
    const mask=context(width,height), copper=context(width,height);
    if (!mask || !copper) return unavailable('This browser could not allocate the copper coverage canvas.');
    const setBoardCoordinates=ctx=>ctx.setTransform(scale,0,0,scale,1-outline.minX*scale,1-outline.minY*scale);
    try {
      setBoardCoordinates(mask);
      mask.fill(outline.path,'evenodd');
      const boardPixels=sampledPixels(mask,width,height);
      if (boardPixels<1) return unavailable('The board interior is too small or invalid at the coverage sampling resolution.');
      const results=[];
      for (const [layer,shapes] of layers) {
        // Yield between layers to allow the viewer to process input and paint.
        await new Promise(resolve=>setTimeout(resolve,0));
        copper.resetTransform();
        copper.globalCompositeOperation='source-over';
        copper.clearRect(0,0,width,height);
        copper.lineCap='round';
        copper.lineJoin='round';
        setBoardCoordinates(copper);
        let omitted=0;
        for (const shape of shapes) if (!shape.hole && !drawCopper(copper,shape)) omitted++;
        copper.globalCompositeOperation='destination-out';
        for (const hole of padDrills.values()) drawCopper(copper,hole);
        for (const hole of shapes) if (hole.hole) drawCopper(copper,hole);
        copper.resetTransform();
        copper.globalCompositeOperation='destination-in';
        copper.drawImage(mask.canvas,0,0);
        const pixels=sampledPixels(copper,width,height);
        results.push({layer,areaMm2:pixels/(scale*scale),percent:100*pixels/boardPixels,omitted});
      }
      return {boardAreaMm2:boardPixels/(scale*scale),sampleMm:1/scale,layers:results};
    } finally {
      copper.canvas.width=0;
      mask.canvas.width=0;
    }
  }

  root.KiCadCopperCoverage={measure};
})(globalThis);
