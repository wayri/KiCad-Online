/** Switch real Three.js camera types while preserving the target-plane scale. */
export function resizeProjection(camera,aspect){
 camera.aspect=aspect;
 if(camera.isOrthographicCamera){const height=camera.top-camera.bottom;camera.left=-height*aspect/2;camera.right=height*aspect/2;}
 camera.updateProjectionMatrix();
}
export function fitProjection(camera,distance,aspect=camera.aspect){
 if(camera.isOrthographicCamera){const height=2*distance*Math.tan(Math.PI/8);camera.zoom=1;camera.top=height/2;camera.bottom=-height/2;}
 resizeProjection(camera,aspect);
}
export function projectionCamera(THREE,camera,controls,orthographic){
 if(Boolean(camera.isOrthographicCamera)===Boolean(orthographic))return camera;
 const aspect=camera.aspect||1,distance=Math.max(.001,camera.position.distanceTo(controls.target)),height=camera.isOrthographicCamera?(camera.top-camera.bottom)/camera.zoom:2*distance*Math.tan(camera.fov*Math.PI/360)/camera.zoom;
 const next=orthographic?new THREE.OrthographicCamera(-height*aspect/2,height*aspect/2,height/2,-height/2,camera.near,camera.far):new THREE.PerspectiveCamera(45,aspect,camera.near,camera.far);
 next.position.copy(camera.position);next.quaternion.copy(camera.quaternion);next.up.copy(camera.up);
 if(!orthographic){const direction=camera.position.clone().sub(controls.target).normalize();next.position.copy(controls.target).addScaledVector(direction,height/(2*Math.tan(Math.PI/8)));}
 next.aspect=aspect;next.updateProjectionMatrix();next.updateMatrixWorld();controls.object=next;return next;
}
/** Scale about the point under the pointer on the orbit target plane. */
export function zoomCameraAt(THREE,camera,controls,factor,cursor,rect){
 if(!Number.isFinite(factor)||factor<=0||!rect.width||!rect.height)return false;
 const target=controls.target,offset=camera.position.clone().sub(target);
 const orthographic=camera.isOrthographicCamera;
 const scale=orthographic?camera.zoom:offset.length();
 const desired=orthographic?scale*factor:scale/factor;
 const min=orthographic?Math.max(.001,controls.minZoom):controls.minDistance;
 const max=orthographic?Math.min(10000,controls.maxZoom):controls.maxDistance;
 const next=Math.max(min,Math.min(max,desired));
 if(!scale||next===scale)return false;
 camera.updateMatrixWorld();
 const depth=target.clone().project(camera).z;
 const x=2*(cursor.x-rect.left)/rect.width-1,y=1-2*(cursor.y-rect.top)/rect.height;
 const shift=new THREE.Vector3(x,y,depth).unproject(camera).sub(target);
 shift.multiplyScalar(1-(orthographic?scale/next:next/scale));
 if(orthographic){camera.zoom=next;camera.updateProjectionMatrix();}
 else camera.position.copy(target).add(offset.setLength(next));
 target.add(shift);camera.position.add(shift);
 return true;
}
export function projectionPixelsPerMm(camera,height,depth){return camera.isOrthographicCamera?height*camera.zoom/(camera.top-camera.bottom):height*camera.zoom/(2*Math.tan(camera.fov*Math.PI/360)*depth);}
