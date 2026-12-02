import * as THREE from "three";

import { MKController } from "./mk_controller.ts";
import { VRController } from "./vr_controller.js";
import { ThreeToJolt } from "./threeToJolt.ts";
import { Jolt, LAYER } from "./physics.ts";

import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export class ThreeCanvas {
    private scene: THREE.Scene;
    private renderer: THREE.WebGLRenderer;
    private time: THREE.Timer;
    private timeDelta: {current: number} = {current: 0};

    private targetCam: THREE.PerspectiveCamera | THREE.OrthographicCamera | null = null;

    private threeToJolt: ThreeToJolt;
    private MK: MKController;
    private VR: VRController;
    private interactableObjs: THREE.Object3D[] = [];

    private VRIsEnabled: boolean = false;

    constructor (
        rendererOverloads: {
            width: number, height: number
        } = {width: window.innerWidth, height: window.innerHeight}
    ) {
        // create a scene obj
        this.scene = new THREE.Scene();
        // set up a <canvas> element, this will render the 3D scene
        this.renderer = new THREE.WebGLRenderer();
        this.renderer.setSize(rendererOverloads.width, rendererOverloads.height);
        // add it to our DOM
        document.body.appendChild(this.renderer.domElement);
        // also set up a timer so we can get delta time
        this.time = new THREE.Timer();
        // connect it to the native page visibility API to avoid overflows when the page is not closed
        this.time.connect(document);

        // create a three to jolt obj (connects jolt physics bodies with three js meshes)
        this.threeToJolt = new ThreeToJolt(this.timeDelta);
        // create a MK controller, pass the renderer, timeDelta, threeToJolt, and interactable objs array
        this.MK = new MKController(
            this.renderer, 
            this.timeDelta, 
            this.threeToJolt, 
            this.interactableObjs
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
        // init the scene
        this.initScene();
    }

    // sets up the scene before running update loops
    private initScene(): void {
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

                // and set its position
                const newPos: THREE.Vector3 = new THREE.Vector3(0, -2, 5);
                this.threeToJolt.updateThreeToJoltBody(
                    this.VR.Dolly.body,
                    {position: newPos, rotation: null},
                    null
                );
            }
        });

        // disable the VR dolly body from the physics sim
        if (this.VR.Dolly.body !== null) {
            this.threeToJolt.togglePhysicsForThreeObj(this.VR.Dolly.body, true);
        }

        // create some cubes
        const cubeOne: THREE.Mesh = this.threeToJolt.createCube(
            {width: 0.5, height: 0.5, depth: 0.5}, 
            {color: 0xff00ff, transparent: false, opacity: 1},
            {position: new THREE.Vector3(3, 0, 0), rotation: new THREE.Quaternion()},
            {
                motionType: Jolt.EMotionType_Dynamic, 
                layer: LAYER.MOVING, 
                mass: 1, 
                restitution: 0,
                degreesOfFreedom: Jolt.EAllowedDOFs_All
            }
        );
        const cubeTwo: THREE.Mesh = this.threeToJolt.createCube(
            {width: 1, height: 1, depth: 1}, 
            {color: 0xff0000, transparent: false, opacity: 1},
            {position: new THREE.Vector3(-3, 0, 0), rotation: new THREE.Quaternion()},
            {
                motionType: Jolt.EMotionType_Dynamic, 
                layer: LAYER.MOVING, 
                mass: 2, 
                restitution: 0,
                degreesOfFreedom: Jolt.EAllowedDOFs_All
            }
        );
        // create a floor
        const floor: THREE.Mesh = this.threeToJolt.createCube(
            {width: 15, height: 1, depth: 15}, 
            {color: 0x00ff00, transparent: false, opacity: 1},
            {position: new THREE.Vector3(0, -5, 0), rotation: new THREE.Quaternion()},
            {
                motionType: Jolt.EMotionType_Static, 
                layer: LAYER.NON_MOVING, 
                mass: 100, 
                restitution: 0, 
                degreesOfFreedom: Jolt.EAllowedDOFs_All
            }
        );

        // add the created objs to our scene
        this.scene.add(cubeOne, cubeTwo, floor);
        // add the cubes we want to interact with to our array of interactable objs
        this.interactableObjs.push(cubeOne, cubeTwo);

        // handle the MK controller's dolly and interaction controller here
        const {Dolly, InteractionController} = this.MK;
        if (Dolly.body !== null && InteractionController.crosshair !== null) {
            const dollyPos: THREE.Vector3 = new THREE.Vector3(0, 0, 5);

            this.threeToJolt.updateThreeToJoltBody(
                Dolly.body, 
                {position: dollyPos, rotation: null},
                null
            );

            this.scene.add(Dolly.body, InteractionController.crosshair);
        }
    }

    // init any miscellaneous features/fns here
    private initMisc(): void {
        // during window resize, resize the three canvas to fit the size of the site
        window.addEventListener("resize", (ev: UIEvent) => {
            // set the size of the renderer's DOMElement
            this.renderer.setSize(window.innerWidth, innerHeight);
            // update the camera's aspect ratio
            this.targetCam?.updateProjectionMatrix();
        });
    }

    // this is our parent function that holds any functions that wants to update... similar to unity
    private update(): void {
        // update the three js meshs and associated physics objs
        this.threeToJolt.update();
        // update the time delta
        this.updateTimeDelta();
        // update the MK/VR controller depending on when VR is enabled or not
        if (this.VRIsEnabled)
            this.VR.update();
        else
            this.MK.update();
    }

    // updates time delta
    private updateTimeDelta(): void {
        this.time.update();
        this.timeDelta.current = this.time.getDelta();
    }
}
