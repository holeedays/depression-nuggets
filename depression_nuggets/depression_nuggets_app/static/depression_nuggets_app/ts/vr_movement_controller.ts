import * as THREE from "three";

import { clamp } from "./utils.ts";
import { MovementControllerBase } from "./movement_controller_base.ts";
import type { XRInputData, VRDolly } from "./vr_controller.ts";
import { type ActiveInteraction } from "./interaction_controller_base.ts";
import { type ThreeToJolt } from "./threeToJolt.ts";

export class VRMovementController extends MovementControllerBase {
    private activeInteractions: {
        left: ActiveInteraction | null,
        right: ActiveInteraction | null
    };

    private currentRotDeg: THREE.Vector2 = new THREE.Vector2();

    private currentHorizontalSens: number;
    private maxHorizontalSens: number;
    private horizontalSensAccelerationRate: number;
    private horizontalSensAccelerationThreshold: number;

    private currentMoveSpeed: number;
    private maxMoveSpeed: number;
    private moveSpeedAcelerationRate: number;
    private moveSpeedAccelerationThreshold: number;

    constructor(
        movementObject: VRDolly,
        threeToJolt: ThreeToJolt,
        timeDelta: {current: number},
        activeInteractions: {
            left: ActiveInteraction | null,
            right: ActiveInteraction | null
        },

        verticalSens: number,
        horizontalSens: number,
        maxHorizontalSens: number,
        horizontalAccelerationRate: number,
        horizontalAccelerationThreshold: number,

        moveSpeed: number,
        maxMoveSpeed: number,
        moveSpeedAccelerationRate: number,
        moveSpeedAccelerationThreshold: number,
        sprintSpeed: number
    ) {
        // init the base interface class
        super(movementObject, threeToJolt, timeDelta, verticalSens, horizontalSens, moveSpeed, sprintSpeed);

        // init the additional references
        this.activeInteractions = activeInteractions;

        // init the additional params
        this.currentHorizontalSens = horizontalSens;
        this.maxHorizontalSens = maxHorizontalSens;
        this.horizontalSensAccelerationRate = horizontalAccelerationRate;
        this.horizontalSensAccelerationThreshold = horizontalAccelerationThreshold;

        this.currentMoveSpeed = moveSpeed;
        this.maxMoveSpeed = maxMoveSpeed;
        this.moveSpeedAcelerationRate = moveSpeedAccelerationRate;
        this.moveSpeedAccelerationThreshold = moveSpeedAccelerationThreshold;
    }
    
    public init(): void {

    }

    protected initRotationControls(): void {

    }

    protected initMovementControls(): void {
    }

    // run this in the render loop
    public update(session: XRSession): void {   
        // access the native XR API by mozilla
        session.inputSources.forEach((inputSource: XRInputSource) => {
            if (inputSource.gamepad === undefined) {
                console.warn("There is no gamepad that exists for this input source: ", inputSource);
                return;
            }

            // wrap all the relevant inputs into a js obj
            const controllerData: XRInputData = {
                handedness: inputSource.handedness,
                buttons: inputSource.gamepad.buttons,
                axes: inputSource.gamepad.axes
            };

            // check which controller this data belongs to

            // if the controller is the right one, then update rotations
            if (controllerData.handedness === "right")
                this.updateRotation(controllerData);
            if (controllerData.handedness === "left")
                this.updatePosition(controllerData);
        });
    }

    // updates the rotation of the dolly
    protected updateRotation(rightControllerData: XRInputData): void {
        if (this.movementObject.body === null) {
            console.warn("The movement object's body hasn't been initialized");
            return;
        }

        /*
            - buttons[0]: primary trigger
            - buttons[1]: primary squeeze (grip)
            - buttons[2]: primary touchpad
            - buttons[3]: primary thumbstick <-- what we want
            - buttons[4]+: additional face or secondary buttons (if present)
        */

        /*
            - axes[0], axes[1]: primary X, Y touchpad
            - axes[2], axes[3]: primary X (left, right), Y (up, down) thumbstick <-- what we want
        */

        // get how much the paddle has moved on the X axes; value is normalized between [-1, 1]
        const paddleHorizontalShift: number = rightControllerData.axes[2] ?? 0;

        /*
            horizontal rotation (around the y axis) will accelerate towards a max horizontal sens rate

            however, this requires that the paddle is almost shifted all the way for it to accelerate, or else
            it'll just go back to the base horizontal sens
        */
        if (Math.abs(paddleHorizontalShift) > this.horizontalSensAccelerationThreshold) {
            this.currentHorizontalSens = clamp(
                this.currentHorizontalSens * this.horizontalSensAccelerationRate, 
                this.horizontalSens, 
                this.maxHorizontalSens
            );
        }
        else {
            this.currentHorizontalSens = this.horizontalSens;
        }

        // now calculate the rotation in degrees and add it to the global currentRotDeg var
        this.currentRotDeg.y += (
            // we have to evaluate if this value is equal to 0 because -shift/shift returns NaN when we divide anything by 0...
            paddleHorizontalShift === 0 ?
            0 :
            // paddle horizontal shift is used as the direction here (so whether we are rotating left or right)
            -paddleHorizontalShift/Math.abs(paddleHorizontalShift) * this.currentHorizontalSens * this.timeDelta.current
        );

        /*
            convert the rotation into separate eulers for each axes then convert it to quats

            for our case, the controller will only rotate around the y axis, the actual rotation along the x axis
            will simply be done so by the user
        */
        const eulerRotY: THREE.Euler = new THREE.Euler(
            0, 
            (this.camStartingRotDeg.y + this.currentRotDeg.y) * Math.PI/180, 
            0
        );
        const quatRotY: THREE.Quaternion = new THREE.Quaternion().setFromEuler(eulerRotY);

        // set the body to this updated rotation
        this.threeToJolt.updateThreeToJoltBody(
            this.movementObject.body,
            {position: null, rotation: quatRotY},
            null
        );
    }

    // updates the position of the dolly
    protected updatePosition(leftControllerData: XRInputData): void {
        if (this.movementObject.body === null) {
            console.warn("The movement object's body hasn't been initialized");
            return;
        }

        /*
            - buttons[0]: primary trigger
            - buttons[1]: primary squeeze (grip)
            - buttons[2]: primary touchpad
            - buttons[3]: primary thumbstick <-- what we want
            - buttons[4]+: additional face or secondary buttons (if present)
        */

        /*
            - axes[0], axes[1]: primary X, Y touchpad
            - axes[2], axes[3]: primary X (left, right), Y (up, down) thumbstick <-- what we want
        */

        // get how much the paddles has moved on the axes
        const paddleHorizontalShift: number = leftControllerData.axes[2] ?? 0;
        const paddleVerticalShift: number = (
            /*
                if the vertical axes of the paddle is undefined OR the user is currently interacting with something on their
                left controller, set the vertical shift to 0 

                if interacting, the vertical axes will be used for moving the interacted object back and towards the player
            */
            leftControllerData.axes[3] === undefined || this.activeInteractions.left !== null ?
            0 :
            leftControllerData.axes[3]
        );

        // calculate the normalized movement vector pointing in the same direction as the dolly's forward
        const bodyCurrentWorldRot: THREE.Quaternion = new THREE.Quaternion();
        this.movementObject.body.getWorldQuaternion(bodyCurrentWorldRot);

        const movementVectorNormalized: THREE.Vector3 = (
            new THREE.Vector3(paddleHorizontalShift, 0, paddleVerticalShift)
            .applyQuaternion(bodyCurrentWorldRot)
            .normalize()
        );

        /*
            buttons[3] represents the thumbstick button

            like all buttons, thumbstick presses range from [0, 1] (0 = not pressed, 1 = fully pressed)
            however, unlike the controller grip buttons, thumbstick doesn't have a gradient value
            (e.g. thumbstick values is either 0 or 1, not in between)

            as such, we can just determine if the thumbstick is being pressed if it isn't 0 or > 0
            the thumbstick press will determine if we are sprinting or not
        */
        const isSprinting: boolean = (leftControllerData.buttons[3]?.value ?? 0) > 0;
        // get additional movement speed based on whether the thumbstick is pressed or not
        const sprintDiff: number = isSprinting ? this.sprintSpeed - this.moveSpeed : 0;

        // like updateRotation(), updatePosition() also has a gradual acceleration mechanic (on top of the sprint speed)
    
        // if either shift in the vertical or horizontal axes has a greater magnitude than the acceleration threshold
        if (
            Math.max(
                Math.abs(paddleHorizontalShift), Math.abs(paddleVerticalShift)
            ) > this.moveSpeedAccelerationThreshold
        ) {
            // update the move speed
            this.currentMoveSpeed = clamp(
                this.currentMoveSpeed * this.moveSpeedAcelerationRate,
                this.moveSpeed + sprintDiff,
                this.maxMoveSpeed + sprintDiff
            );
        }
        else {
            // else put it back to the base move speed
            this.currentMoveSpeed = this.moveSpeed;
        }

        // move the movement object's body now
        
        // first calculate the velocity
        const velocity: THREE.Vector3 = (
            // this scales the movement vector to the given distance
            movementVectorNormalized
            .multiplyScalar(this.currentMoveSpeed * this.timeDelta.current)
            // this makes sure that the we will be at that at the movement vector's given pos in the next frame
            .multiplyScalar(1/this.timeDelta.current)
        );

        // then update the body
        this.threeToJolt.updateThreeToJoltBody(
            this.movementObject.body,
            null,
            {
                velocity: velocity, 
                /*
                    also prevent any unwanted rotation from collisions (degree of freedom is restricted to y axis
                    but that still implicates that the player obj can rotate uncontrollably on the y axis when hit)
                */
                angularVelocity: new THREE.Vector3(), 
                force: null, 
                narrowPhaseCheck: true, 
                preserveGravity: true
            }
        );
    }   
}