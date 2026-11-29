import * as THREE from "three";

import { VRInteractionController } from "./vr_interaction_controller.ts";
import { VRMovementController } from "./vr_movement_controller.ts";
import { ThreeToJolt } from "./threeToJolt.ts";
import { LAYER, Jolt } from "./physics.ts";

import { 
    VRButton, 
    XRControllerModelFactory,
    OculusHandModel,
    OculusHandPointerModel
} from "three/addons/Addons.js";

import { type CameraType, createCamera } from "./camera.ts";


export interface VRDolly {
    cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
    body: THREE.Object3D | null,
    controllers: {
        left: THREE.XRTargetRaySpace, 
        right: THREE.XRTargetRaySpace,
        leftGrip: THREE.XRGripSpace,
        rightGrip: THREE.XRGripSpace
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

    get Dolly(): VRDolly {
        return this.dolly;
    }
    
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
            maxHorizontalSens: 70,
            horizontalSensAccelerationRate: 1.01,
            horizontalSensAccelerationThreshold: 0.8,

            moveSpeed: 4,
            maxMoveSpeed: 8,
            moveSpeedAccelerationRate: 1.01,
            moveSpeedAccelerationThreshold: 0.8,
            sprintSpeed: 20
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

    // inits the VR controller
    public init(VRButtonCallbackFn: (ev: MouseEvent) => void): void {
        // init the VR base first
        this.initVRBase(VRButtonCallbackFn);
        // init the controllers
        this.initControllers();
        // init the interaction controller
        this.interactionController.init();
        // init the dolly
        this.initDolly();
    }

    // inits the base features to allow VR to occur 
    private initVRBase(VRButtonCallbackFn: (ev: MouseEvent) => void): void {
        // set up renderer
        this.renderer.xr.enabled = true;
        // this increases resolution on the quest
        this.renderer.xr.setFramebufferScaleFactor(2.0);
        // create a VR button
        const VRHTMLButton: HTMLElement = VRButton.createButton(this.renderer);
        // add a callback when the button is click (this is for updating states in the code)
        VRHTMLButton.addEventListener("click", VRButtonCallbackFn);
        // add the button to the body
        document.body.append(VRHTMLButton);
    }

    // sets up the controllers and puts them into the scene + sets variables/fields relating to the controllers
    private initControllers(): void {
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

        // set references to these controllers + grips in our dolly obj field
        this.dolly.controllers = {
            left: leftController, 
            right: rightController, 
            leftGrip: leftControllerGrip, 
            rightGrip: rightControllerGrip
        };
    }

    // inits the base transforms for the dolly
    private initDolly(): void {
        if (this.dolly.controllers === null) {
            console.warn("VR controllers haven't been initialized");
            return;
        }

        // create a body for the dolly
        this.dolly.body = this.threeToJolt.createCylinder(
            {halfHeight: 1, radius: 1},
            {color: 0x000000, transparent: true, opacity: 0},
            {position: new THREE.Vector3(), rotation: new THREE.Quaternion()},
            {   
                motionType: Jolt.EMotionType_Dynamic, 
                layer: LAYER.MOVING, 
                mass: 10, 
                restitution: 0,
                convexRadius: 0.05, 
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
        body.add(
            cam,
            controllers.left,
            controllers.right,
            controllers.leftGrip,
            controllers.rightGrip
        );
    }

    // pass this into the render update loop
    public update(): void {
        const XRSession: XRSession | null = this.renderer.xr.getSession();
        if (XRSession === null) {
            console.warn("XR session doesn't exist");
            return;
        }

        // update the interaction controller
        this.interactionController.update(XRSession);
        // update the movement controller
        this.movementController.update(XRSession);
    }
}
