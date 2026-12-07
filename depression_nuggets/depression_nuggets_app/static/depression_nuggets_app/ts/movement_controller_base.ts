import * as THREE from "three";

import type { ThreeToJolt } from "./threeToJolt.ts";
import type { MKDolly } from "./mk_controller.ts";
import type { VRDolly } from "./vr_controller.ts";

// functions as an interface class for any movement controllers
export abstract class MovementControllerBase {
    protected movementObject: MKDolly | VRDolly;
    protected threeToJolt: ThreeToJolt;
    protected timeDelta: {current: number};

    protected camStartingRotDeg: THREE.Vector2 = new THREE.Vector2();
    protected verticalSens: number;
    protected horizontalSens: number;
    protected moveSpeed: number;
    protected sprintSpeed: number;

    constructor(
        movementObject: MKDolly | VRDolly,
        threeToJolt: ThreeToJolt,
        timeDelta: {current: number},

        verticalSens: number,
        horizontalSens: number,
        moveSpeed: number,
        sprintSpeed: number
    ) {
        // references
        this.movementObject = movementObject;
        this.threeToJolt = threeToJolt;
        this.timeDelta = timeDelta;

        // params
        this.verticalSens = verticalSens;
        this.horizontalSens = horizontalSens;
        this.moveSpeed = moveSpeed;
        this.sprintSpeed = sprintSpeed;
    } 

    get CamStartingRotDeg(): THREE.Vector2 {
        return this.camStartingRotDeg;
    }
    set CamStartingRotDeg(newRotDeg: THREE.Vector2) {
        if (newRotDeg.x > 90 || newRotDeg.x < -90) {
            console.warn("Must set the rotation around the x axis in range [-90,90]");
            return;
        }

        this.camStartingRotDeg = newRotDeg;
    }

    public abstract init(): void;
    protected abstract initRotationControls(): void;
    protected abstract initMovementControls(...args: any[]): void;

    public abstract update(...args: any[]): void;
    protected abstract updateRotation(...args: any[]): void;
    protected abstract updatePosition(...args: any[]): void;
}
