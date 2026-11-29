import * as THREE from "three";
import { InteractionControllerBase, type ActiveInteraction } from "./interaction_controller_base.ts";
import { ThreeToJolt } from "./threeToJolt.ts";
import type { XRInputData, VRDolly } from "./vr_controller.ts";
import { clamp, getVelocity } from "./utils.ts";
import { defined } from "three/tsl";


export class VRInteractionController extends InteractionControllerBase {
    private dolly: VRDolly;
    
    private activeInteractions: {
        left: ActiveInteraction | null,
        right: ActiveInteraction | null
    } = {left: null, right: null};
    private isSelectingLeft: boolean = false;
    private isSelectingRight: boolean = false;

    private minHoldDist: number;
    private maxHoldDist: number;
    private holdIncrementRate: number;

    get ActiveInteractions(): {
        left: ActiveInteraction | null,
        right: ActiveInteraction | null
    } {
        return this.activeInteractions;
    }

    constructor(
        dolly: VRDolly,
        threeToJolt: ThreeToJolt,
        sceneObjs: THREE.Object3D[],
        timeDelta: {current: number},

        raycastNear: number,
        raycastFar: number,

        minHoldDist: number,
        maxHoldDist: number,
        holdIncrementRate: number
    ) {
        // init the base class/interface
        super(threeToJolt, sceneObjs, timeDelta, raycastNear, raycastFar);

        // set the additional references
        this.dolly = dolly;
        this.timeDelta = timeDelta;

        // set the additional params
        this.minHoldDist = minHoldDist;
        this.maxHoldDist = maxHoldDist;
        this.holdIncrementRate = holdIncrementRate;
    }

    public init(): void {
        // init the controllers (and their associated event logic)
        this.initInteractionControls();
        // init the raycast geometry (mainly for visual purposes)
        this.initRaycasterGeometry();
    };

    // init the controllers field and add the event logic tied to each controller
    protected initInteractionControls(): void {
        if (this.dolly.controllers === null) {
            console.warn("The controllers haven't been initialized");
            return;
        }

        // create the callback fns

        // event fired when the select key of the controller is pressed (this is the forward facing button on
        // the quest controller)
        const onSelectStart: THREE.EventListener<
            {data: XRInputSource}, 
            "selectstart", 
            THREE.XRTargetRaySpace
        > = (
            ev: {data: XRInputSource;} & 
            THREE.Event<"selectstart", 
            THREE.XRTargetRaySpace>
        ) => {
            if (this.dolly.controllers === null)
                return;

            if (ev.target === this.dolly.controllers.left)
                this.isSelectingLeft = true;
            if (ev.target === this.dolly.controllers.right)
                this.isSelectingRight = true;
        };

        // event fired when the select key of the controller is released 
        const onSelectEnd: THREE.EventListener<
            {data: XRInputSource}, 
            "selectend", 
            THREE.XRTargetRaySpace
        > = (
            ev: {data: XRInputSource;} & 
            THREE.Event<"selectend", 
            THREE.XRTargetRaySpace>
        ) => {
            if (this.dolly.controllers === null)
                return;
            
            if (ev.target === this.dolly.controllers.left)
                this.isSelectingLeft = false;
            if (ev.target === this.dolly.controllers.right)
                this.isSelectingRight = false;
        }


        // now add the event callback fns to their respective controllers

        // destructure the left/right controller for legibility purposes
        const {left, right} = this.dolly.controllers;

        // attach selectstart and selectend event listeners to both controllers
        left.addEventListener("selectstart", onSelectStart);
        left.addEventListener("selectend", onSelectEnd);
        right.addEventListener("selectstart", onSelectStart);
        right.addEventListener("selectend", onSelectEnd);
    };

    // inits the lines that come out of the VR controllers
    private initRaycasterGeometry(): void {
        if (this.dolly.controllers === null) {
            console.warn("Controllers have not been initialized");
            return;
        }

        // create a new geometry pointing towards the camera's forward
        const geometry: THREE.BufferGeometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, 0, -1)
        ]);

        // create a line from the given geometry
        const lineMaterial: THREE.LineBasicMaterial = new THREE.LineBasicMaterial({color: 0xffff00});
        const line: THREE.Line = new THREE.Line(geometry, lineMaterial);
        line.name = "line";
        // scale the z, longer would be fine in this case
        line.scale.z = 50;  

        // parent a copy of the line to the controllers
        this.dolly.controllers.left.add(line.clone());
        this.dolly.controllers.right.add(line.clone());
    }

    // updates the interaction controller, run this thru the render loop
    public update(session: XRSession): void {
        // get the raycast results at this frame
        const raycastResults: [THREE.Intersection[], THREE.Intersection[]] = this.updateRaycasts();
        // update interaction logic with the results
        this.updateInteractionLogic(raycastResults);
        // update active interactions if there are any
        this.updateActiveInteractions(session);
    };

    // raycasts from the current position of the controllers and returns a tuple of intersecting results
    protected updateRaycasts(): [THREE.Intersection[], THREE.Intersection[]] {
        if (this.dolly.controllers === null) {
            console.warn("Controllers are not initialized");
            return [[], []];
        }

        // destructure the left and right controllers
        const {left, right} = this.dolly.controllers;

        /*
            since the controllers are children of the dolly, 
            we need to get the world quaternions and positions for our raycasting logic
        */

        // create quaternions to hold the left/right controller world quaternions
        const leftControllerWorldQuat: THREE.Quaternion = new THREE.Quaternion();
        const rightControllerWorldQuat: THREE.Quaternion = new THREE.Quaternion();
        // also create vector3s to hold the world positions as well
        const leftControllerWorldPos: THREE.Vector3 = new THREE.Vector3();
        const rightControllerWorldPos: THREE.Vector3 = new THREE.Vector3();
        // set the quaternions and positions
        left.getWorldQuaternion(leftControllerWorldQuat);
        right.getWorldQuaternion(rightControllerWorldQuat);
        left.getWorldPosition(leftControllerWorldPos);
        right.getWorldPosition(rightControllerWorldPos);

        // get the directions for where the raycast should be looking at
        const leftControllerForward: THREE.Vector3 = (
            new THREE.Vector3(0, 0, -1).applyQuaternion(leftControllerWorldQuat)
        );
        const rightControllerForward: THREE.Vector3 = (
            new THREE.Vector3(0, 0, -1).applyQuaternion(rightControllerWorldQuat)
        );

        // create the raycasts with the origin at each controller's respective position and their forward pos
        const leftControllerRaycaster: THREE.Raycaster = new THREE.Raycaster(
            leftControllerWorldPos,
            leftControllerForward
        );
        const rightControllerRaycaster: THREE.Raycaster = new THREE.Raycaster(
            rightControllerWorldPos,
            rightControllerForward
        );

        // return the results as a tuple of left controller intersections and right controller intersections
        return [
            leftControllerRaycaster.intersectObjects(this.interactableSceneObjs),
            rightControllerRaycaster.intersectObjects(this.interactableSceneObjs)
        ];
    };

    // updates the interaction logic of the left and right controller based on the current raycast results
    protected updateInteractionLogic(raycastResults: [THREE.Intersection[], THREE.Intersection[]]): void {
        if (this.dolly.controllers === null) {
            console.warn("Controllers are not initialized");
            return;
        }

        // get the results for each independent controller from the raycast results tuple
        const leftControllerResults: THREE.Intersection[] = raycastResults[0];
        const rightControllerResults: THREE.Intersection[] = raycastResults[1];

        // check the event logic relating to the left controller

        /*
            if the raycast is intersecting with stuff and we are currently pressing the select/trigger button on the controller 
            and the active interaction's left property currently doesn't have a reference
        */
        if (
            leftControllerResults.length > 0 &&
            this.isSelectingLeft &&
            this.activeInteractions.left === null 
        ) {
            // pick up the object
            this.activeInteractions.left = this.activateInteraction(
                this.dolly.controllers.left, leftControllerResults
            ); 

            // destructure the active interactions object for readability purposes for the following if statement
            const {left, right} = this.activeInteractions;

            // if the interacted obj for the left and right controller are the same
            if (
                left !== null && 
                right !== null &&
                left.intersection.object === right.intersection.object
            ) {
                // deactivate the interaction for the right controller
                this.deactivateInteraction(right);
                // toggle of the the isSelectingRight boolean flag
                this.isSelectingRight = false;
            }
        }
        // if the select button on the controller is released and something is being held on the left controller
        else if (
            !this.isSelectingLeft &&
            this.activeInteractions.left !== null 
        ) {
            // drop the object
            this.activeInteractions.left = this.deactivateInteraction(this.activeInteractions.left);

        }
        // if nothing is being held currently
        else if (this.activeInteractions.left === null) {
            /*
                indicate we aren't pressing the select button currently (prevents unexpected pick ups if the button is 
                consistently held down without initially pointing at something to begin with
            */
            this.isSelectingLeft = false;
        }
        

        // check the event logic relating to the right controller; do the same thing as the left controller's logic
        if (
            rightControllerResults.length > 0 &&
            this.isSelectingRight &&
            this.activeInteractions.right === null
        ) {
            this.activeInteractions.right = this.activateInteraction(
                this.dolly.controllers.right, rightControllerResults
            );
            
            // destructure the active interactions object for readability purposes for the following if statement
            const {left, right} = this.activeInteractions;

            // if the interacted obj for the left and right controller are the same
            if (
                left !== null && 
                right !== null &&
                left.intersection.object === right.intersection.object
            ) {
                // deactivate the interaction for the left controller
                this.deactivateInteraction(left);
                // toggle of the the isSelectingLeft boolean flag
                this.isSelectingLeft = false;
            }
        }
        else if (
            !this.isSelectingRight &&
            this.activeInteractions.right !== null 
        ) {
            this.activeInteractions.right = this.deactivateInteraction(this.activeInteractions.right);

        }
        else if (this.activeInteractions.right === null) {
            this.isSelectingRight = false;
        }
    };

    // handles the initial "pick-up" stage of the interaction (e.g. player picks up with the obj)
    private activateInteraction(
        controller: THREE.XRTargetRaySpace, 
        raycastResults: THREE.Intersection[]
    ): ActiveInteraction | null {
        // get the closest obj interacted with
        const closestRaycastIntersection: THREE.Intersection | undefined = raycastResults[0];
        // this will never happen but typescript demands this check
        if (closestRaycastIntersection === undefined)
            return null;

        // get the initial local matrix 

        // get the obj from the intersection
        const raycastedObj: THREE.Object3D = closestRaycastIntersection.object;
        // get its world matrix 
        const raycastedObjWorldMatrix: THREE.Matrix4 = raycastedObj.matrixWorld.clone();
        // as well as the controller's matrix
        const controllerWorldMatrix: THREE.Matrix4 = controller.matrixWorld.clone();
        // calculate the raycasted obj's local matrix (in controller's local space)
        const initialLocalMatrix: THREE.Matrix4 = controllerWorldMatrix.invert().multiply(raycastedObjWorldMatrix);

        // also get the distance between the raycasted obj and the controller on pickup

        // create Vector3's to hold the world pos of the raycasted obj and the controller
        let raycastedObjWorldPos: THREE.Vector3 = new THREE.Vector3();
        let controllerWorldPos: THREE.Vector3 = new THREE.Vector3();

        // set the world position to these Vector3's
        raycastedObj.getWorldPosition(raycastedObjWorldPos);
        controller.getWorldPosition(controllerWorldPos);

        // calculate the distance between these 2 Vector3's
        const currentHoldDist: number = raycastedObjWorldPos.distanceTo(controllerWorldPos);

        // pause the physics for the obj, though only partially (the obj still responds to collisions)
        this.threeToJolt.pausePhysicsForThreeObj(raycastedObj, true);

        // return an active interaction obj (this will be assigned to the corresponding property in the global activeInteractions obj)
        return {
            intersection: closestRaycastIntersection,
            initialLocalMatrix: initialLocalMatrix,
            /*
                init an array to hold the world positions the racyasted obj has been in while being held

                do note this will not hold all world positions, it will only world positions in which the
                general direction of the vectors follow the same direction
            */
            previousWorldPositions: [raycastedObjWorldPos],
            currentHoldDist: currentHoldDist
        };
    }

    // handles the "dropping" stage of the interaction (e.g. players drops the obj)
    private deactivateInteraction(
        currentActiveInteraction: ActiveInteraction
    ): null {
        // destructure the needed properties
        const {intersection, previousWorldPositions} = currentActiveInteraction;
        
        // get the interacted obj
        const interactedObj: THREE.Object3D = intersection.object;

        // get the velocity the obj is supposed to be at when it is released
        const throwVelocity: THREE.Vector3 = this.getThrowVelocity(interactedObj, previousWorldPositions, 3);

        // apply the new velocity to the interacted obj
        this.threeToJolt.updateThreeToJoltBody(
            interactedObj,
            null,
            {velocity: throwVelocity, angularVelocity: null, force: null, preserveGravity: false}
        );
        // resume the physics body associated with this obj
        this.threeToJolt.resumePhysicsForThreeObj(interactedObj);

        // return null (this will be assigned to the corresponding property in the global activeInteractions obj)
        return null;
    }

    // updates any active interactions for the left and right controllers
    private updateActiveInteractions(session: XRSession): void {
        if (this.dolly.controllers === null) {
            console.warn("Controllers are not initialized");
            return;
        }

        // get the XR session data of the left and right controller
        const sessionData: [XRInputData | null, XRInputData | null] = this.getXRSessionData(session);

        if (this.activeInteractions.left !== null && sessionData[0] !== null) {
            // update the current hold dist of the active interaction obj
            this.updateCurrentHoldDist(sessionData[0], this.activeInteractions.left);
            // update the active interaction
            this.updateActiveInteraction(
                this.dolly.controllers.left, this.activeInteractions.left
            );
        }
        if (this.activeInteractions.right !== null && sessionData[1]) {
            // update the current hold dist of the active interaction obj
            this.updateCurrentHoldDist(sessionData[1], this.activeInteractions.right);
            // update the active interaction
            this.updateActiveInteraction(
                this.dolly.controllers.right, this.activeInteractions.right
            );    
        }
    }

    // gets the XR input data of the left and right controller
    private getXRSessionData(
        session: XRSession
    ): [XRInputData | null, XRInputData | null] {

        // create a tuple to hold the XR input data for the left and right controller (respectively)
        const dataTuple: [XRInputData | null, XRInputData | null] = [null, null];

        // iterate through the session
        session.inputSources.forEach((inputSource: XRInputSource) => {
            if (inputSource.gamepad === undefined) {
                console.warn("There is no gamepad that exists for this input source: ", inputSource);
                return;
            }

            // get the relevant data from the input source poll
            const data: XRInputData = {
                handedness: inputSource.handedness,
                buttons: inputSource.gamepad.buttons,
                axes: inputSource.gamepad.axes
            };

            // assign the corresponding data based on their handedness to the corresponding index of the tuple
            if (data.handedness === "left")
                dataTuple[0] = data;
            else if (data.handedness === "right")
                dataTuple[1] = data;
        });

        return dataTuple;
    }

    // updates the current hold dist for the given active interaction and the current input data
    private updateCurrentHoldDist(
        data: XRInputData,
        currentActiveInteraction: ActiveInteraction,
    ): void {
        // get the vertical paddle shift
        const verticalPaddleShift: number = data.axes[3] ?? 0;
        /*
            set the current hold dist of the current active interaction obj

            since the currentActiveInteraction is an obj, it passed by reference
            we can simply modify the currentHoldDist property directly and it'll affect the original obj
        */
        if (currentActiveInteraction.currentHoldDist === null) {
            console.warn("Current hold dist property doesn't exist");
            return;
        }

        currentActiveInteraction.currentHoldDist = (
            clamp(
                verticalPaddleShift === 0 ?
                currentActiveInteraction.currentHoldDist :
                // verticalPaddleShift here acts as the direction (whether to increase/decrease the current hold dist)
                currentActiveInteraction.currentHoldDist + (
                    -verticalPaddleShift/Math.abs(verticalPaddleShift) * this.holdIncrementRate * this.timeDelta.current
                ),
                this.minHoldDist,
                this.maxHoldDist
            )
        )
    }

    // updates an active interaction provided the given controller and the current active interaction obj
    protected updateActiveInteraction(
        controller: THREE.XRTargetRaySpace,
        currentActiveInteraction: ActiveInteraction
    ): void {
        // destructure the needed properties 
        const {intersection, initialLocalMatrix, previousWorldPositions, currentHoldDist} = currentActiveInteraction;

        // get the new transforms for the interactable obj
        const {newPos, newQuat, newScale} = this.getNewTransform(
            controller, initialLocalMatrix, currentHoldDist
        );

        // get the velocity based on the new position of the interacted obj

        // get the interacted obj
        const interactedObj: THREE.Object3D = intersection.object;
        // create a vector3 to store the interacted obj's current world pos
        const currentInteractedObjWorldPos: THREE.Vector3 = new THREE.Vector3();
        // get the world position
        interactedObj.getWorldPosition(currentInteractedObjWorldPos);
        // now get the velocity to go from the obj's current pos to the new pos, scaled by the current timeDelta
        const velocity: THREE.Vector3 = getVelocity(currentInteractedObjWorldPos, newPos, this.timeDelta.current);

        // update the world pos array for this current active interaction based on its world pos
        this.updateWorldPosArray(currentInteractedObjWorldPos, previousWorldPositions);

        // finally update the physics body associated with this obj 
        this.threeToJolt.updateThreeToJoltBody(
            interactedObj, 
            null,
            {velocity: velocity, angularVelocity: null, force: null, preserveGravity: false}
        );
    }

    // calculates and returns the new pos, quat, scale of the interacted obj of the given local matrix and hold dist
    protected getNewTransform(
        controller: THREE.XRTargetRaySpace,
        initialLocalMatrix: THREE.Matrix4,
        holdDist: number | null
    ): {newPos: THREE.Vector3, newQuat: THREE.Quaternion, newScale: THREE.Vector3} {
        // get the world matrix of the controller 
        const controllerWorldMatrix: THREE.Matrix4 = controller.matrixWorld.clone();
        // the resultant matrix is = current controller world transform matrix x local transformation matrix during time of pickup
        // (read right to left)
        const resultantMatrix: THREE.Matrix4 = controllerWorldMatrix.multiply(initialLocalMatrix);

        // create vars to hold the new pos, quat, and scale resulting from the resultant matrix
        let newPos: THREE.Vector3 = new THREE.Vector3();
        const newQuat: THREE.Quaternion = new THREE.Quaternion();
        const newScale: THREE.Vector3 = new THREE.Vector3();

        /*
            decomposing the matrix separates the matrix into its different components, we can then just handle each 
            component separately (this is more convenient than setting the matrix explicitly)

            do note that if the matrix represents a local matrix of an object whose parent is non-uniformly scaled, decomposition
            might not work as intended
        */
        resultantMatrix.decompose(
            newPos,
            newQuat,
            newScale
        );

        // if hold dist is null, just return the newPos unchanged and write to the console something's wrong
        if (holdDist === null) {
            console.warn("Current hold dist is not a number");
        }
        else {
            // get the controller position 
            let controllerWorldPos: THREE.Vector3 = new THREE.Vector3();
            controller.getWorldPosition(controllerWorldPos);
            // get the normalized vector pointing from the controller position to the new position 
            const normalizedDirVector: THREE.Vector3 = (
                new THREE.Vector3()
                .subVectors(newPos, controllerWorldPos)
                .normalize()
            );

            // set the new pos as the controller pos + the dir vector scaled by the current hold dist
            newPos = controllerWorldPos.add(
                normalizedDirVector.multiplyScalar(holdDist)
            );
        }

        return {newPos: newPos, newQuat: newQuat, newScale: newScale};
    }
}
