import * as THREE from "three";
import { RoomEnvironment, type GLTF } from "three/addons/Addons.js";

import { MKController } from "./mk_controller.ts";
import { VRController } from "./vr_controller.js";
import { ThreeToJolt } from "./threeToJolt.ts";
import { GLTFProcessor } from "./GLTF_processor.ts";
import { Jolt, LAYER } from "./physics.ts";

export class ThreeCanvas {
    private scene: THREE.Scene;
    private renderer: THREE.WebGLRenderer;
    private time: THREE.Timer;
    private timeDelta: {current: number} = {current: 0};

    private targetCam: THREE.PerspectiveCamera | THREE.OrthographicCamera | null = null;

    private threeToJolt: ThreeToJolt;
    private modelsProcessor: GLTFProcessor;
    private MK: MKController;
    private VR: VRController;
    private interactableObjs: THREE.Object3D[] = [];

    private VRIsEnabled: boolean = false;

    private djangoConfig: HTMLDivElement | null;

    constructor (
        rendererOverloads: {
            width: number, height: number
        } = {width: window.innerWidth, height: window.innerHeight}
    ) {
        // create a scene obj
        this.scene = new THREE.Scene();
        // set up a <canvas> element, this will render the 3D scene
        const canvas = document.createElement('canvas');
        const gl: WebGL2RenderingContext = canvas.getContext('webgl2', {
            antialias: true,
            xrCompatible: true,
        })!;
        this.renderer = new THREE.WebGLRenderer({canvas, context: gl});
        // set size and width of renderer
        this.renderer.setSize(rendererOverloads.width, rendererOverloads.height);
        // add it to our DOM
        document.body.appendChild(this.renderer.domElement);

        // also set up a timer so we can get delta time
        this.time = new THREE.Timer();
        // connect it to the native page visibility API to avoid overflows when the page is not closed
        this.time.connect(document);

        // create a three to jolt obj (connects jolt physics bodies with three js meshes)
        this.threeToJolt = new ThreeToJolt(this.timeDelta);
        
        // create a GLTFProcessor to aid with loading in external GLTF models
        this.modelsProcessor = new GLTFProcessor();

        // init the django config field
        this.djangoConfig = document.querySelector("#django-config");

        // create a MK controller, pass the renderer, timeDelta, threeToJolt, interactable objs array, and django config
        this.MK = new MKController(
            this.renderer, 
            this.timeDelta, 
            this.threeToJolt, 
            this.interactableObjs,
            this.djangoConfig
        );
        // create a VR controller as well, pass the renderer, timeDelta, threeToJolt, and interactable objs array
        this.VR = new VRController(
            this.renderer, 
            this.timeDelta, 
            this.threeToJolt, 
            this.interactableObjs
        );
    }

    // this function initializes the init function and the animation loop (for our update)
    public async initUtils(): Promise<void> {
        // do a one time initalizaiton of anything we want here
        await this.init();
        /*
            also since async may take a while, this might falsely create a huge time delta (which can cause bad
            physics since the jolt solver relies on the time frame to determine its collision iterations) 
            as such, we should reset the timer
        */
        this.time.reset();
        // set up the update loop (NOTE: this has to be used for webXR projects)
        this.renderer.setAnimationLoop(() => {
            // update the mechanisms 
            this.update();
            // render the updated scene
            this.targetCam = (
                this.VRIsEnabled ?
                this.VR.Dolly.cam :
                this.MK.Dolly.cam
            );
            // render the scene and the camera
            this.renderer.render(this.scene, this.targetCam);
        });
        // init other miscellaneous features/fns
        this.initMisc();
    }

    // this is our start function that executes at the beginning of a script
    private async init(): Promise<void> {
        // init the physics
        await this.threeToJolt.init();
        // init the MK and VR controller
        this.initControllers();
        // init the scene
        await this.initScene();
    }

    // inits and sets up anything related to the MK and VR controller 
    private initControllers(): void {
        // init the MK controller
        this.MK.init();
        // init the VR controller
        this.VR.init(() => {
            // this callback fn happens when VR is enabled 

            // toggle the VR is enabled boolean
            this.VRIsEnabled = true;

            // remove the MK dolly
            if (this.MK.Dolly.body !== null) {
                // remove it from the scene
                this.scene.remove(this.MK.Dolly.body);
                // remove it from the physics scene
                this.threeToJolt.togglePhysicsForThreeObj(this.MK.Dolly.body, true);
            }
            /*
                also remove the crosshair from the MK interaction controller 
                (which is not attached to the dolly)
            */
            if (this.MK.InteractionController.crosshair !== null)
                 this.scene.remove(this.MK.InteractionController.crosshair);

            // add the VR dolly and the raycast geometry
            if (this.VR.Dolly.body !== null && this.VR.Dolly.controllers !== null) {
                // destructure the needed properties from the dolly
                const {body, controllers} = this.VR.Dolly;

                // add the corresponding items to the scene
                this.scene.add(
                    body,
                    /*
                        the raycaster geometry will be in world pos to avoid weird bugs changing it in local space
                        (lines are really funky)
                    */
                    controllers.left.raycasterGeometry,
                    controllers.right.raycasterGeometry
                );
                // add the VR dolly back to the physics scene
                this.threeToJolt.togglePhysicsForThreeObj(body, false);

                // and set its transforms (it's more or less the same as MK controller's set up below)

                // set pos (same pos as MKController)
                const newPos: THREE.Vector3 = new THREE.Vector3(14, 0, -5);
                this.threeToJolt.updateThreeToJoltBody(
                    this.VR.Dolly.body,
                    {position: newPos, rotation: null},
                    null
                );
                // and rot (again, same rot as MKController)
                this.VR.MovementController.CamStartingRotDeg = new THREE.Vector2(0, 90);
            }
        });

        // disable the VR dolly body from the physics sim
        if (this.VR.Dolly.body !== null) {
            this.threeToJolt.togglePhysicsForThreeObj(this.VR.Dolly.body, true);
        }

        // handle the MK controller's dolly/cam transforms and interaction controller here
        if (this.MK.Dolly.body !== null && this.MK.InteractionController.crosshair !== null) {
            // set the initial pos of the dolly
            const dollyPos: THREE.Vector3 = new THREE.Vector3(14, 0, -5);
            this.threeToJolt.updateThreeToJoltBody(
                this.MK.Dolly.body, 
                {position: dollyPos, rotation: null},
                null
            );
            // set the initial starting rotation of the camera
            this.MK.MovementController.CamStartingRotDeg = new THREE.Vector2(0, 90);

            this.scene.add(this.MK.Dolly.body, this.MK.InteractionController.crosshair);
        }
    }
    // sets up the scene before running update loops
    private async initScene(): Promise<void> {
        // load the gltfs
        await this.loadGLTFs();
        // load lighting (important for gltfs)
        this.loadLighting();
        // load the background
        this.loadBG();

        // commenting this out for now

        // create some cubes
        // const cubeOne: THREE.Mesh = this.threeToJolt.createCube(
        //     {width: 0.5, height: 0.5, depth: 0.5}, 
        //     {color: 0xff00ff, transparent: false, opacity: 1},
        //     {position: new THREE.Vector3(3, 0, 0), rotation: new THREE.Quaternion()},
        //     {
        //         motionType: Jolt.EMotionType_Dynamic, 
        //         layer: LAYER.MOVING, 
        //         mass: 1, 
        //         restitution: 0,
        //         linearDamping: 0.1,
        //         degreesOfFreedom: Jolt.EAllowedDOFs_All
        //     }
        // );
        // const cubeTwo: THREE.Mesh = this.threeToJolt.createCube(
        //     {width: 1, height: 1, depth: 1}, 
        //     {color: 0xff0000, transparent: false, opacity: 1},
        //     {position: new THREE.Vector3(-3, 0, 0), rotation: new THREE.Quaternion()},
        //     {
        //         motionType: Jolt.EMotionType_Dynamic, 
        //         layer: LAYER.MOVING, 
        //         mass: 2, 
        //         restitution: 0,
        //         linearDamping: 0.1,
        //         degreesOfFreedom: Jolt.EAllowedDOFs_All
        //     }
        // );
        // create a floor
        // const floor: THREE.Mesh = this.threeToJolt.createCube(
        //     {width: 15, height: 1, depth: 15}, 
        //     {color: 0x00ff00, transparent: false, opacity: 1},
        //     {position: new THREE.Vector3(0, -5, 0), rotation: new THREE.Quaternion()},
        //     {
        //         motionType: Jolt.EMotionType_Static, 
        //         layer: LAYER.NON_MOVING, 
        //         mass: 100, 
        //         restitution: 0, 
        //         linearDamping: 0.1,
        //         degreesOfFreedom: Jolt.EAllowedDOFs_All
        //     }
        // );

        // // add the created objs to our scene
        // this.scene.add(cubeOne, cubeTwo);
        // // add the cubes we want to interact with to our array of interactable objs
        // this.interactableObjs.push(cubeOne, cubeTwo);
    }

    // init any miscellaneous features/fns here
    private initMisc(): void {
        // during window resize, resize the three canvas to fit the size of the site
        window.addEventListener("resize", (ev: UIEvent) => {
            // set the size of the renderer's DOMElement
            this.renderer.setSize(window.innerWidth, innerHeight);

            // update the camera's aspect ratio
            if (this.targetCam === null) 
                return;

            // get the new aspect ratio
            const aspectRatio: number = window.innerWidth / window.innerHeight;

            // check whether the cam is perspective or ortho
            if (this.targetCam instanceof THREE.PerspectiveCamera) {
                this.targetCam.aspect = aspectRatio;
            }
            else {
                // aspect ratio is only required to be included in the left and righ components
                this.targetCam.left = (-aspectRatio) / 2;
                this.targetCam.right = (aspectRatio) / 2;
                this.targetCam.top = 1 / 2;
                this.targetCam.bottom = - 1/ 2;
            }

            this.targetCam.updateProjectionMatrix();
        });
    }

    // loads GLTFs
    private async loadGLTFs(): Promise<void> {
        if (this.djangoConfig === null) {
            console.warn("Django config doesn't exist");
            return;
        }

        // retrieve the static path from the django config
        const staticPath: string | undefined = this.djangoConfig.dataset.staticPath;
        if (staticPath === undefined) {
            console.warn("Static path attribute is not configured on the django config");
            return;
        }

        // get the model 
        const model: GLTF = await this.modelsProcessor.loadGLTF(
            staticPath + "depression_nuggets_app/3d_assets/test_export_3.glb"
        );

        // load the GLTF
        this.scene.add(model.scene);
        // edit its transforms
        model.scene.position.y -= 3;
        model.scene.scale.setScalar(0.22);
        
        // add the loaded meshes to the physics scene here...

        // create a regular expression to find items whose parent contains '[ACTIVE]' in their name
        const dynamicObjsRegexName: RegExp = new RegExp(/\[ACTIVE\]/);
        // also create another regular expression to find items whose parent contains '[STATIC]' in their name
        const staticObjsRegexName: RegExp = new RegExp(/\[STATIC\]/);

        // traverse the scene
        model.scene.traverse((child: THREE.Object3D) => {
            // get the parent name of the child
            const parentName: string = child.parent?.userData.name ?? "";

            // if the parent name of the child matches the regex
            if (dynamicObjsRegexName.test(parentName)) {
                // create a dynamic physics body for this group or mesh
                this.threeToJolt.createPhysicsBodyForMeshOrObject(
                    child,
                    Jolt.EMotionType_Dynamic,
                    LAYER.MOVING,
                    10,
                    0,
                    0.1,
                    Jolt.EAllowedDOFs_All
                );

                // push the child into the array of interactable objs (to be used by the interaction controllers)
                this.interactableObjs.push(child);
            }
            /*
                if the obj's name does not match the dynamic regex then check if matches the static obj regex 
            */
            else if (staticObjsRegexName.test(parentName)) {
                // then we add a static/kinematic body to these meshes
                this.threeToJolt.createPhysicsBodyForMeshOrObject(
                    child,
                    Jolt.EMotionType_Kinematic,
                    LAYER.NON_MOVING,
                    100,
                    0,
                    0.1,
                    Jolt.EAllowedDOFs_All
                ); 
            }
        });
    }

    // configures the lighting fot the scene
    private loadLighting(): void {
        // you need ambient light for the actual gltf to render for some reason
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.1);
        this.scene.add(ambientLight);

        // you also need a room environment (hdr material) to render metallic materials
        const pmremGenerator: THREE.PMREMGenerator = new THREE.PMREMGenerator(this.renderer);
        // we're just loading the default texture
        const envTexture: THREE.CubeTexture = (
            pmremGenerator
            .fromScene(new RoomEnvironment())
            .texture
        );
        this.scene.environment = envTexture;
        // reduce the intensity of the environment light
        this.scene.environmentIntensity = 0.05;
    }

    // loads the background for the scene
    private loadBG(): void {
        if (this.djangoConfig == null) {
            console.warn("Django config doesn't exist in the DOM");
            return;
        }

        // retrieve the static path from the django config dom element
        const staticPath: string | undefined = this.djangoConfig.dataset.staticPath;
        if (staticPath === undefined) {
            console.warn("Static path attribute is not configured on the django config");
            return;
        }

        // create a texture loader
        const textureLoader: THREE.TextureLoader = new THREE.TextureLoader();
        // load the element
        textureLoader.load(
            staticPath + "depression_nuggets_app/images/nyc_hdr_bg.jpg", 
            // on load
            (texture: THREE.Texture) => {
                // makes the background a hdr background (e.g. panoramic view)
                texture.mapping = THREE.EquirectangularReflectionMapping;
                // set the color space to SRGB ro prevent washed out colors
                texture.colorSpace = THREE.SRGBColorSpace;
                // set scene bg to this texture
                this.scene.background = texture;
                // rotate the bg slightly to avoid seeing the seam (when the image's ends joins)
                this.scene.backgroundRotation.set(0, Math.PI / 2, 0);
                // make the bg slightly darker
                this.scene.backgroundIntensity = 0.4;
            }
        );
    }

    // this is our parent function that holds any functions that wants to update... similar to unity
    private update(): void {
        // update the time delta
        this.updateTimeDelta();

        // update the three js meshs and associated physics objs
        this.threeToJolt.update();

        // update the MK/VR controller depending on when VR is enabled or not
        if (this.VRIsEnabled)
            this.VR.update();
        else
            this.MK.update();
    }

    // updates time delta
    private updateTimeDelta(): void {
        this.time.update();
        /* 
            we will clamp time delta to 1/30 and below to prevent excessive time delta skips
            (which can affect physics stepping)

            though doing this will not make position updates consistent (since we're not actually scaling
            updates by the actually time between frames), this will have to be a necessary tradeoff to make
            sure that our physics works smoothly
        */
        this.timeDelta.current = Math.min(
            this.time.getDelta(), 1/30
        );
    }
}
