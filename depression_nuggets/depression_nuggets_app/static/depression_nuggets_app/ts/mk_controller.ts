import * as THREE from "three";

import { MKMovementController } from "./mk_movement_controller.ts";
import { MKInteractionController } from "./mk_interaction_controller.ts";
import { ThreeToJolt } from "./threeToJolt.ts";
import { Jolt, LAYER } from "./physics.ts";

import { type CameraType, createCamera } from "./camera.ts";

export interface MKDolly {
    cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
    body: THREE.Object3D | null,
}

export class MKController {
    private dolly: MKDolly;
    private threeToJolt: ThreeToJolt;

    private movementController: MKMovementController;
    private interactionController: MKInteractionController;

    get Dolly(): MKDolly{
        return this.dolly;
    }

    get MovementController(): MKMovementController {
        return this.movementController;
    }

    get InteractionController(): MKInteractionController {
        return this.interactionController;
    }

    constructor(
        renderer: THREE.WebGLRenderer,
        timeDelta: {current: number},
        threeToJolt: ThreeToJolt,
        interactableObjs: THREE.Object3D[],
        djangoConfig: HTMLDivElement | null,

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
            moveSpeed: number,
            sprintSpeed: number
        } = {
            verticalSens: 30,
            horizontalSens: 40,
            moveSpeed: 15,
            sprintSpeed: 50
        },
        interactionSettings: {
            raycastNear: number,
            raycastFar: number,
            crosshairSize: THREE.Vector3,
            crosshairDist: number
        } = {
            raycastNear: 0,
            raycastFar: Number.POSITIVE_INFINITY,
            crosshairSize: new THREE.Vector3(0.02, 0.02, 0.02),
            crosshairDist: 1
        }
    ) {
        // destructure properties from the settings
        const {camType, fov, aspectRatio, nearClip, farClip} = cameraSettings;
        const {verticalSens, horizontalSens, moveSpeed, sprintSpeed} = movementSettings;
        const {raycastNear, raycastFar, crosshairSize, crosshairDist} = interactionSettings;

        // create a new dolly
        this.dolly = {
            // the body will be initialized later (after the jolt physics system has been initialized)
            body: null,
            cam: createCamera(camType, fov, aspectRatio, nearClip, farClip)
        };
        // assign the three to jolt reference
        this.threeToJolt = threeToJolt;

        // set up the movement controller; this sets up the basic movement of the camera including position updating and rotations
        this.movementController = new MKMovementController(
            this.dolly,  
            threeToJolt,
            timeDelta,
            renderer,
            verticalSens,
            horizontalSens,
            moveSpeed,
            sprintSpeed 
        );

        // set up the interaction controller; this sets up basic pick up interactions
        this.interactionController = new MKInteractionController(
            this.dolly,
            threeToJolt,
            interactableObjs,
            timeDelta,
            djangoConfig,
            raycastNear,
            raycastFar,
            crosshairSize,
            crosshairDist
        );
    }

    // inits the camera controller
    public init(): void {
        // init the dolly (the player object that contains the camera and anything else pertaining to a person)
        this.initDolly();
        // init the movement controller
        this.movementController.init();
        // init the interaction controller
        this.interactionController.init();
    }

    // init the dolly
    private initDolly(): void {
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

        // update the position of the cam before childing it to the dolly body
        this.dolly.cam.position.y += 1;
        // child the cam to the dolly body
        this.dolly.body.add(
            this.dolly.cam
        );
    }

    // run this in the render loop
    public update(): void {
        // update the movement controller
        this.movementController.update();
        // update the interaction controller
        this.interactionController.update();
    }
}