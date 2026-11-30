import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const modelUrl=id=>import.meta.env.BASE_URL+'assets/pets/'+id+'.glb';
export const loadCompanionAsset=id=>new GLTFLoader().loadAsync(modelUrl(id));
