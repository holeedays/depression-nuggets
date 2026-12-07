import * as THREE from "three";

import { VRInteractionController } from "./vr_interaction_controller.ts";
import { VRMovementController } from "./vr_movement_controller.ts";
import { ThreeToJolt } from "./threeToJolt.ts";
import { LAYER, Jolt } from "./physics.ts";

import { VRButton, XRControllerModelFactory } from "three/addons/Addons.js";

import { type CameraType, createCamera } from "./camera.ts";


export interface Controller {
    root: THREE.XRTargetRaySpace,
    grip: THREE.XRGripSpace,
    raycasterGeometry: THREE.Line 
}

export interface VRDolly {
    cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
    body: THREE.Object3D | null,
    controllers: {
        left: Controller,
        right: Controller
    } | null
}

// this interface will be used in the interaction and movement controllers
export interface XRInputData {
    handedness: XRHandedness,
    /*
        buttons has 4+ indices:

        - buttons[0]: primary trigger
        - buttons[1]: primary squeeze (grip)
        - buttons[2]: primary touchpad
        - buttons[3]: primary thumbstick <-- what we want
        - buttons[4]+: additional face or secondary buttons (if present)
    */
    buttons: Readonly<GamepadButton[]>,
    /*
        axes has 4 indices:

        - axes[0], axes[1]: primary X, Y touchpad
        - axes[2], axes[3]: primary X (left, right), Y (up, down) thumbstick <-- what we want
    */
    axes: Readonly<number[]>
}

export class VRController {
    private renderer: THREE.WebGLRenderer;
    private threeToJolt: ThreeToJolt;

    private dolly: VRDolly;
    private interactionController: VRInteractionController;
    private movementController: VRMovementController;

    constructor(
        renderer: THREE.WebGLRenderer,
        timeDelta: {current: number},
        threeToJolt: ThreeToJolt,
        interactableObjs: THREE.Object3D[],

        cameraSettings: {
            camType: CameraType,
            fov: number,
            aspectRatio: number,
            nearClip: number,
            farClip: number
        } = {
            camType: "perspective", 
            fov: 75, 
            aspectRatio: window.innerWidth/window.innerHeight, 
            nearClip: 0.1, 
            farClip: 1000,
        },
        movementSettings: {
            verticalSens: number,
            horizontalSens: number,
            maxHorizontalSens: number,
            horizontalSensAccelerationRate: number,
            horizontalSensAccelerationThreshold: number,
            moveSpeed: number,
            maxMoveSpeed: number,
            moveSpeedAccelerationRate: number,
            moveSpeedAccelerationThreshold: number,
            sprintSpeed: number
        } = {
            verticalSens: 30,
            horizontalSens: 40,
            maxHorizontalSens: 100,
            horizontalSensAccelerationRate: 1.05,
            horizontalSensAccelerationThreshold: 0.8,

            moveSpeed: 4,
            maxMoveSpeed: 8,
            moveSpeedAccelerationRate: 1.01,
            moveSpeedAccelerationThreshold: 0.8,
            sprintSpeed: 12
        },
        interactionSettings: {
            minHoldDist: number,
            maxHoldDist: number,
            holdIncrementRate: number
        } = {
            minHoldDist: 0.5,
            maxHoldDist: 7,
            holdIncrementRate: 4
        }
    ) {
        // init the references
        this.renderer = renderer;
        this.threeToJolt = threeToJolt;

        // destructure the settings objs
        const {camType, fov, aspectRatio, nearClip, farClip} = cameraSettings;
        const {
            verticalSens, 
            horizontalSens, 
            maxHorizontalSens, 
            horizontalSensAccelerationRate,
            horizontalSensAccelerationThreshold,
            moveSpeed, 
            maxMoveSpeed,
            moveSpeedAccelerationRate,
            moveSpeedAccelerationThreshold,
            sprintSpeed
        } = movementSettings;
        const {minHoldDist, maxHoldDist, holdIncrementRate} = interactionSettings;

        // create the dolly
        this.dolly = {
            cam: createCamera(camType, fov, aspectRatio, nearClip, farClip),
            body: null,
            controllers: null
        };

        // init the VR interaction controller
        this.interactionController = new VRInteractionController(
            this.dolly,
            threeToJolt,
            interactableObjs,
            timeDelta,
            0,
            Number.POSITIVE_INFINITY,
            minHoldDist,
            maxHoldDist,
            holdIncrementRate
        );
        // init the movement controller
        this.movementController = new VRMovementController(
            this.dolly, 
            threeToJolt,
            timeDelta,
            this.interactionController.ActiveInteractions,

            verticalSens,
            horizontalSens,
            maxHorizontalSens,
            horizontalSensAccelerationRate,
            horizontalSensAccelerationThreshold,

            moveSpeed,
            maxMoveSpeed,
            moveSpeedAccelerationRate,
            moveSpeedAccelerationThreshold,
            sprintSpeed
        );
    }

    get Dolly(): VRDolly {
        return this.dolly;
    }
    get MovementController(): VRMovementController {
        return this.movementController;
    }
    get InteractionController(): VRInteractionController {
        return this.interactionController;
    }

    // inits the VR controller
    public init(VRSessionStartCallbackFn: () => void): void {
        // init the VR base first
        this.initVRBase(VRSessionStartCallbackFn);
        // init the controllers
        this.initControllers();
        // init the interaction controller
        this.interactionController.init();
        // init the dolly
        this.initDolly();
    }

    // inits the base features to allow VR to occur 
    private initVRBase(VRSessionStartCallbackFn: () => void): void {
        // set up renderer
        this.renderer.xr.enabled = true;
        // this increases resolution on the quest
        this.renderer.xr.setFramebufferScaleFactor(2.0);
        // add a callback when render session starts (this is for updating states in the code)
        this.renderer.xr.addEventListener("sessionstart", () => VRSessionStartCallbackFn());
        // create a VR button
        const VRHTMLButton: HTMLElement = VRButton.createButton(this.renderer);
        // add the button to the body
        document.body.append(VRHTMLButton);
    }

    // sets up the controllers and puts them into the scene + sets variables/fields relating to the controllers
    private initControllers(): void {
        // get the controllers 
        const [[leftController, leftControllerGrip], [rightController, rightControllerGrip]] = this.getControllers();

        // set references to these controllers + grips in our dolly obj field
        this.dolly.controllers = {
            left: {
                root: leftController,
                grip: leftControllerGrip,
                raycasterGeometry: this.createRaycasterGeometry()
            },
            right: {
                root: rightController,
                grip: rightControllerGrip,
                raycasterGeometry: this.createRaycasterGeometry()
            }
        };
    }

    /*
        retrieves the controllers and its grips 

        returns a tuple of this structure: [[leftController, leftControllerGrip],[rightController, rightControllerGrip]]
    */
    private getControllers(): [
        [THREE.XRTargetRaySpace, THREE.XRGripSpace],[THREE.XRTargetRaySpace, THREE.XRGripSpace]
    ] {
        // get the XR manager from the renderer
        const XRManager: THREE.WebXRManager = this.renderer.xr;

        // set up controllers

        // left controller
        const leftController: THREE.XRTargetRaySpace = XRManager.getController(0);
        leftController.name = "left";

        // right controller
        const rightController: THREE.XRTargetRaySpace = XRManager.getController(1);
        rightController.name = "right";

        // set up controller grips
        const controllerModelFactory: XRControllerModelFactory = new XRControllerModelFactory();

        // left grip
        const leftControllerGrip: THREE.XRGripSpace = XRManager.getControllerGrip(0);
        leftControllerGrip.add(
            controllerModelFactory.createControllerModel(leftControllerGrip)
        );

        // right grip
        const rightControllerGrip: THREE.XRGripSpace = XRManager.getControllerGrip(1);
        rightControllerGrip.add(
            controllerModelFactory.createControllerModel(rightControllerGrip)
        );

        return [[leftController, leftControllerGrip],[rightController, rightControllerGrip]];
    }

    // creates a raycaster geometry line (signifies where the vr controller is pointing at)
    private createRaycasterGeometry(
        startPos: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
        endPos: THREE.Vector3 = new THREE.Vector3(0, 0, -1),
        color: string | number = 0xffff00
    ): THREE.Line {
        // create a new geometry pointing towards the camera's forward
        const geometry: THREE.BufferGeometry = new THREE.BufferGeometry().setFromPoints([
            startPos,
            endPos
        ]);

        // create a line from the given geometry
        const lineMaterial: THREE.LineBasicMaterial = new THREE.LineBasicMaterial({color: color});
        const line: THREE.Line = new THREE.Line(geometry, lineMaterial);
        line.name = "line";
        /*
            sometimes the raycast geometry dissappears even though it's not supposed to (for example, standing
            in front of a mesh and then the line just dissappears)

            setting frustumCalled to false resolves it
        */
        line.frustumCulled = false;

        // DO NOT SET SCALE, STUFF WILL BREAK
        // line.scale.z = 100;

        return line;
    }

    // inits the base transforms for the dolly
    private initDolly(): void {
        if (this.dolly.controllers === null) {
            console.warn("VR controllers haven't been initialized");
            return;
        }

        // create a body for the dolly
        this.dolly.body = this.threeToJolt.createCylinder(
            {halfHeight: 2, radius: 1},
            {color: 0x000000, transparent: true, opacity: 0},
            {position: new THREE.Vector3(), rotation: new THREE.Quaternion()},
            {   
                motionType: Jolt.EMotionType_Dynamic, 
                layer: LAYER.MOVING, 
                mass: 10, 
                restitution: 0,
                convexRadius: 0.05, 
                linearDamping: 0.1,
                degreesOfFreedom: (
                    Jolt.EAllowedDOFs_RotationY | 
                    Jolt.EAllowedDOFs_TranslationX |
                    Jolt.EAllowedDOFs_TranslationY |
                    Jolt.EAllowedDOFs_TranslationZ
                )
            }
        );

        // destructure the properties from dolly for legibility purposes
        const {body, cam, controllers} = this.dolly;

        // set the position and other misc features for the dolly
        body.name = "dolly";
        cam.position.y += 1;
        /*
            NOTE: Do not parent the raycaster geometry into the dolly, only the controller root + grips 
            for each controller obj, we'll add that as separate objs in world space
        */
        body.add(
            cam,
            controllers.left.root,
            controllers.right.root,
            controllers.left.grip,
            controllers.right.grip
        );
    }

    // pass this into the render update loop
    public update(): void {
        const session: XRSession | null = this.renderer.xr.getSession();
        if (session === null)
            return;

        // update the interaction controller
        this.interactionController.update(session);
        // update the movement controller
        this.movementController.update(session);
    }
}
