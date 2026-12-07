import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader, type GLTF } from "three/addons/Addons.js";

export class GLTFProcessor {
    private loader: GLTFLoader;
    private dracoLoader: DRACOLoader;

    constructor() {
        // create the gltf loader and draco loader
        this.loader = new GLTFLoader();
        this.dracoLoader = new DRACOLoader();

        // set up dracoloader: a dracoloader helps decode compressed mesh data
        const dracoLoader = new DRACOLoader();
        dracoLoader.setDecoderPath( '/examples/jsm/libs/draco/' );
        this.loader.setDRACOLoader(dracoLoader);
    }

    // loads the gltf and makes it usable for standard transforms
    public async loadGLTF(path: string): Promise<GLTF> {
        // load the gltf
        const model: GLTF = await this.loader.loadAsync(path);

        // update the world matrix for the gltf scene and its children
        model.scene.updateWorldMatrix(true, true);

        return model;
    }

}
