/* Bounded planar coverage estimate from the same saved primitives as Layout. */
((root) => {
  'use strict';

  const maxRasterSide = 1536;
  const maxVertices = 4000000;
  const tau = Math.PI * 2;
  const outlineJoinMm = 0.01; // KiCad default Edge.Cuts chaining tolerance.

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

  // Keep exact joints first. Snap only pairs of otherwise open ends which
  // each have exactly one candidate within the tolerance.
  function joinOutlineEnds(joints) {
    const loose=new Map(), pairs=new Map();
    for (const [key,ends] of joints) {
      if (ends.length===2) continue;
      if (ends.length!==1) return null;
      const end=ends[0],{x,y}=end.from===key?end.start:end.end;
      const col=Math.floor(x/outlineJoinMm),row=Math.floor(y/outlineJoinMm);
      const cell=col+','+row;
      if (!loose.has(cell)) loose.set(cell,[]);
      loose.get(cell).push({key,x,y,col,row});
      // Exact joints are already unique, so four or more ends in a cell
      // cannot all be paired unambiguously with other cells.
      if (loose.get(cell).length>4) return null;
    }
    for (const cell of loose.values()) for (const a of cell) {
      let match;
      for (let col=a.col-1;col<=a.col+1;col++) for (let row=a.row-1;row<=a.row+1;row++) {
        for (const b of loose.get(col+','+row)||[]) {
          if (a===b || Math.hypot(a.x-b.x,a.y-b.y)>outlineJoinMm+1e-9) continue;
          if (match) return null;
          match=b;
        }
      }
      if (!match) return null;
      pairs.set(a.key,match.key);
    }
    return pairs;
  }

  function drawBezier(path,points,reverse=false) {
    const a=points[reverse?2:1], b=points[reverse?1:2], end=points[reverse?0:3];
    path.bezierCurveTo(a.x,a.y,b.x,b.y,end.x,end.y);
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
      } else if (['line','arc','bezier'].includes(edge.type)) {
        const curve=edge.type==='bezier'?edge.points:null;
        if (curve && curve.length!==4) return null;
        const [start,end]=edge.type==='arc'?[edge.start,edge.end]:[edge.points[0],edge.points.at(-1)];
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
        if (curve) for (const point of curve) include(point);
        const from=pointKey(start), to=pointKey(end);
        if (from===to) {
          if (!curve) return null;
          path.moveTo(start.x,start.y);
          drawBezier(path,curve);
          path.closePath();
          continue;
        }
        const run={start,end,from,to,arc,curve,used:false};
        runs.push(run);
        for (const key of [from,to]) {
          if (!joints.has(key)) joints.set(key,[]);
          joints.get(key).push(run);
        }
      } else return null;
    }
    const pairs=joinOutlineEnds(joints);
    if (!pairs) return null;
    for (const seed of runs) {
      if (seed.used) continue;
      let key=seed.from;
      path.moveTo(seed.start.x,seed.start.y);
      do {
        const run=joints.get(key).find(part=>!part.used);
        if (!run) return null;
        run.used=true;
        const forward=run.from===key;
        const from=forward?run.start:run.end, next=forward?run.end:run.start;
        path.lineTo(from.x,from.y);
        if (run.arc) {
          const {x,y,r,start,end,ccw}=run.arc;
          path.arc(x,y,r,forward?start:end,forward?end:start,forward?ccw:!ccw);
        } else if (run.curve) drawBezier(path,run.curve,!forward);
        else path.lineTo(next.x,next.y);
        key=forward?run.to:run.from;
        key=pairs.get(key)||key;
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
    } else if (shape.type==='bezier' && shape.points?.length===4) {
      path.moveTo(shape.points[0].x,shape.points[0].y);
      drawBezier(path,shape.points);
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
    if (!design?.primitives) return unavailable('The saved PCB drawing could not be read for copper coverage.');
    const layers=new Map((design.layers||[]).filter(layer=>layer.endsWith('.Cu')).map(layer=>[layer,[]]));
    if (!layers.size) return unavailable('The saved PCB does not declare any copper layers.');
    const edges=[], padDrills=new Map();
    let vertices=0;
    for (const primitive of design.primitives) {
      if (primitive.layer==='Edge.Cuts' && !['text','image'].includes(primitive.type) &&
        !['footprint-hit','zone-outline'].includes(primitive.kind)) edges.push(primitive);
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
    const outline=design.unsupportedCoverageEdges?null:boardOutline(edges);
    const message=outline?null:design.unsupportedCoverageEdges?
      'Board coverage is unavailable because Edge.Cuts contains unsupported geometry.':
      edges.length?'Board coverage is unavailable because the saved Edge.Cuts do not form unambiguous closed contours.':
      'Board coverage is unavailable because this PCB has no saved Edge.Cuts outline.';
    let region=outline;
    if (!region) {
      for (const shapes of layers.values()) {
        const bounds=root.KiCadOwnedCanvas.bounds(shapes);
        if (!bounds) continue;
        region=region?{
          minX:Math.min(region.minX,bounds.x),minY:Math.min(region.minY,bounds.y),
          maxX:Math.max(region.maxX,bounds.x+bounds.w),maxY:Math.max(region.maxY,bounds.y+bounds.h),
        }:{minX:bounds.x,minY:bounds.y,maxX:bounds.x+bounds.w,maxY:bounds.y+bounds.h};
      }
      if (!region) return {message,layers:[...layers.keys()].map(layer=>({layer,areaMm2:0,percent:null,omitted:0}))};
    }
    const spanX=region.maxX-region.minX,spanY=region.maxY-region.minY;
    const scale=(maxRasterSide-2)/Math.max(spanX,spanY);
    const width=Math.ceil(spanX*scale)+2,height=Math.ceil(spanY*scale)+2;
    const mask=outline?context(width,height):null, copper=context(width,height);
    const setBoardCoordinates=ctx=>ctx.setTransform(scale,0,0,scale,1-region.minX*scale,1-region.minY*scale);
    try {
      if (!copper || outline && !mask) return unavailable('This browser could not allocate the copper coverage canvas.');
      let boardPixels=null;
      if (mask) {
        setBoardCoordinates(mask);
        mask.fill(outline.path,'evenodd');
        boardPixels=sampledPixels(mask,width,height);
        if (boardPixels<1) return unavailable('The board interior is too small or invalid at the coverage sampling resolution.');
      }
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
        if (mask) {
          copper.globalCompositeOperation='destination-in';
          copper.drawImage(mask.canvas,0,0);
        }
        const pixels=sampledPixels(copper,width,height);
        results.push({layer,areaMm2:pixels/(scale*scale),percent:boardPixels===null?null:Math.min(100,100*pixels/boardPixels),omitted});
      }
      return {boardAreaMm2:boardPixels===null?null:boardPixels/(scale*scale),sampleMm:1/scale,layers:results,message};
    } finally {
      if (copper) copper.canvas.width=0;
      if (mask) mask.canvas.width=0;
    }
  }

  root.KiCadCopperCoverage={measure,boardOutline};
})(globalThis);
