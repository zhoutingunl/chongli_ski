import * as THREE from 'three';

// Keep an opaque, depth-tested silhouette for thin instanced poles without a
// second pass or MSAA. A bounded horizontal expansion leaves the near shape,
// ground contact and height untouched and avoids oversizing very distant poles.
export function pistePoleMaterial(color,minimumCylinderDiameter,maxDiameter){
  const material=new THREE.MeshLambertMaterial({color});
  const viewport=new THREE.Vector4(),focalPixels={value:1};
  material.onBeforeRender=(renderer,scene,camera)=>{
    renderer.getCurrentViewport(viewport);
    focalPixels.value=.5*viewport.w*camera.projectionMatrix.elements[5];
  };
  material.onBeforeCompile=shader=>{
    shader.uniforms.poleFocalPixels=focalPixels;
    shader.uniforms.poleDiameter={value:new THREE.Vector2(minimumCylinderDiameter,maxDiameter)};
    shader.vertexShader='uniform float poleFocalPixels; uniform vec2 poleDiameter;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #ifdef USE_INSTANCING
        // Use the centre of the pole for the whole cylinder, not each vertex.
        float poleDepth=-(modelViewMatrix*instanceMatrix[3]).z;
        float poleWidth=poleDiameter.x*length(instanceMatrix[0].xyz);
        float wanted=1.4*max(0.,poleDepth)/max(1.,poleFocalPixels);
        transformed.xz*=max(1.,min(wanted,poleDiameter.y)/poleWidth);
      #endif
      #include <project_vertex>`);
  };
  return material;
}
