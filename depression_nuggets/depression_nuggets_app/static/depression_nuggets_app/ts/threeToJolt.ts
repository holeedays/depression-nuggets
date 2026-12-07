import * as THREE from "three";
import initJolt from "jolt-physics";
import JOLT = initJolt;

import { Physics, Jolt, getJoltVec3, getJoltRVec3, getJoltQuat, getThreeVec3, getThreeQuat } from "./physics.ts"

export class ThreeToJolt {
    private physics: Physics;
    private timeDelta: {current: number};

    public threeToJoltBodyHashMap: Map<THREE.Object3D,JOLT.Body> = new Map();

    constructor(timeDelta: {current: number}) {
        this.physics = new Physics(timeDelta);
        this.timeDelta = timeDelta;
    }

    // init physics and related things that need to be initialized
    public async init(): Promise<void> {
        // init the physics obj
        await this.physics.init();
    }

    // creates a cube mesh and its corresponding physics body (if enabled) and returns the cube mesh
    public createCube(
        dimensions: {
            width: number, 
            height: number, 
            depth: number, 
        } = {width: 1, height: 1, depth: 1},
        materialSpecs: {
            color: string | number,
            transparent: boolean,
            opacity: number 
        } = {color: 0xff00ff, transparent: false, opacity: 1},
        transform: {
            position: THREE.Vector3,
            rotation: THREE.Quaternion 
        } = {position: new THREE.Vector3(), rotation: new THREE.Quaternion()},
        physics: {
            motionType: number, 
            layer: number, 
            mass: number, 
            restitution: number, 
            linearDamping: number,
            degreesOfFreedom: JOLT.EAllowedDOFs 
        } | null = null
    ): THREE.Mesh {
        // destructure the properties from the objects
        const {width, height, depth} = dimensions;
        const {position, rotation} = transform;

        // set the geometry of the primitive
        const boxGeometry: THREE.BoxGeometry = new THREE.BoxGeometry(width, height, depth);
        // set the color
        const material: THREE.Material = new THREE.MeshBasicMaterial(materialSpecs);
        // create the mesh 
        const cube: THREE.Mesh = new THREE.Mesh(boxGeometry, material);
        // set the position
        cube.position.set(position.x, position.y, position.z);
        // set the rotation
        cube.setRotationFromQuaternion(rotation);

        // if physics are enabled, set the settings for it
        if (physics !== null) {
            // destructure the needed properties from the physics obj
            const {motionType, layer, mass, restitution, linearDamping, degreesOfFreedom} = physics;

            // creates the cube physics body
            const cubePhysicsBody: JOLT.Body | null = this.physics.createCubePhysicsBody(
                getJoltRVec3(position),
                getJoltQuat(rotation),
                getJoltVec3(
                    new THREE.Vector3(width/2, height/2, depth/2)
                ),
                motionType,
                layer,
                mass,
                restitution,
                linearDamping,
                degreesOfFreedom
            ); 

            if (cubePhysicsBody !== null) {
                // add the physics body to the simulation
                this.physics.addPhysicsBody(cubePhysicsBody);
                // and set the hash map
                this.threeToJoltBodyHashMap.set(cube, cubePhysicsBody);
            }   
        }

        return cube;
    }

    // creates a cylinder mesh and its corresponding physics body (if set)
    public createCylinder(
        dimensions: {
            halfHeight: number,
            radius: number,
        } = {halfHeight: 1, radius: 1},
        materialSpecs: {
            color: string | number,
            transparent: boolean,
            opacity: number 
        } = {color: 0xff00ff, transparent: false, opacity: 1},
        transform: {
            position: THREE.Vector3,
            rotation: THREE.Quaternion
        } = {position: new THREE.Vector3(), rotation: new THREE.Quaternion()},
        physics: {
            motionType: number, 
            layer: number, 
            mass: number, 
            restitution: number, 
            convexRadius: number,
            linearDamping: number,
            degreesOfFreedom: JOLT.EAllowedDOFs 
        } | null = null
    ): THREE.Mesh {
        // destructure the properties from the objects
        const {halfHeight, radius} = dimensions;
        const {position, rotation} = transform;

        // set the geometry of the primitive
        const cylinderGeomtry: THREE.CylinderGeometry = new THREE.CylinderGeometry(
            radius, radius, halfHeight*2, 32, 1, false, 0, Math.PI * 2
        );
        // set the color
        const material: THREE.Material = new THREE.MeshBasicMaterial(materialSpecs);
        // create the mesh 
        const cylinder: THREE.Mesh = new THREE.Mesh(cylinderGeomtry, material);
        // set the position
        cylinder.position.set(position.x, position.y, position.z);
        // set the rotation
        cylinder.setRotationFromQuaternion(rotation);

        if (physics !== null) {
            // destructure the needed properties from the physics obj
            const {motionType, layer, mass, restitution, convexRadius, linearDamping, degreesOfFreedom} = physics;

            // creates the cylinder physics body
            const cylinderPhysicsBody: JOLT.Body | null = this.physics.createCylinderPhysicsBody(
                getJoltRVec3(position),
                getJoltQuat(rotation),
                halfHeight,
                radius,
                convexRadius,
                motionType,
                layer,
                mass,
                restitution,
                linearDamping,
                degreesOfFreedom
            ); 

            if (cylinderPhysicsBody !== null) {
                // add the physics body to the simulation
                this.physics.addPhysicsBody(cylinderPhysicsBody);
                // add the cylinder to the hash map
                this.threeToJoltBodyHashMap.set(cylinder, cylinderPhysicsBody);
            }
        }

        return cylinder;
    }

    // creates a body from a given three mesh or object (obj could mean mesh, group, or anything else)
    public createPhysicsBodyForMeshOrObject(
        meshOrObj: THREE.Mesh | THREE.Object3D,
        motionType: JOLT.EMotionType, 
        layer: number,
        mass: number, 
        restitution: number,
        linearDamping: number,
        degreesOfFreedom: JOLT.EAllowedDOFs
    ): void {
        if (this.physics === null) {
            console.warn("Physics hasn't been initialized");
            return ;
        }

        // create the shape from the given mesh (convex hull shape) or object (compound convex hull shape)
        const shape: JOLT.Shape | null = (
            meshOrObj instanceof THREE.Mesh ? 
            this.physics.createShapeForMesh(meshOrObj) :
            this.physics.createShapeForObject(meshOrObj)
        );
        if (shape === null) {
            console.warn("Could not create a shape from mesh or object: ", meshOrObj);
            return;
        }

        // get the mesh or object's world position (will be converted to jolt rvec dataype)
        const meshWorldPos: THREE.Vector3 = new THREE.Vector3();
        meshOrObj.getWorldPosition(meshWorldPos);

        // get the mesh or object's world rotation (will be converted to jolt quat dataype)
        const meshWorldRot: THREE.Quaternion = new THREE.Quaternion();
        meshOrObj.getWorldQuaternion(meshWorldRot);

        // create the jolt body
        const body: JOLT.Body | null = this.physics.createBodyFromShape(
            shape,
            getJoltRVec3(meshWorldPos),
            getJoltQuat(meshWorldRot),
            motionType,
            layer,
            mass,
            restitution,
            linearDamping,
            degreesOfFreedom
        );

        if (body === null) {
            console.warn("Could not create a jolt body from the given three mesh");
            return;
        }

        // add the body to the physics sim
        this.physics.addPhysicsBody(body);
        // map the mesh/obj to the body in the hash map
        this.threeToJoltBodyHashMap.set(meshOrObj, body);
    }

    // updates three objs and their corresponding physics objs
    // run this in the render loop
    public update(): void {
        // updates the jolt physics bodies as well as the corresponding three js mesh
        // we have to set the value as an arrow function because it's lexically scoped compared to standard functions...
        // essentially we lose reference to the 'this' keyword if we pass this function into a callback
        this.physics.update(() => {
            this.threeToJoltBodyHashMap.forEach((joltBody: JOLT.Body, threeObj: THREE.Object3D) => {

                // handle additional logic for dynamic jolt bodies
                if (joltBody.GetMotionType() === Jolt.EMotionType_Dynamic) 
                    this.adjustVelocityOfDynamicBody(joltBody);

                // copy the jolt body's transforms to the three obj
                this.copyJoltTransformsToThree(joltBody, threeObj);
            });
        });
    }

    // adjust the velocity of a dynamic body (to prevent tunneling in case they go a bit too fast)
    private adjustVelocityOfDynamicBody(
        joltBody: JOLT.Body,
        /*
            this threshold will determine when we should actually adjust the velocity, this is in meters/second

            though the default seems large, keep in mind that most objects in the scene can move upwards of
            50+ meters per frame.... assuming 1/30 seconds per frame (the lower end of frame rate), you'll be going 
            1500 m/s
        */
        velocityThreshold: number = 1500
    ): void {
        // get the current velocity of the body
        const bodyVelocity: JOLT.Vec3 = joltBody.GetLinearVelocity();
        // if the velocity's magnitude is greater than the stipulated velocity threshold segmented per frame
        if (bodyVelocity.Length() > velocityThreshold * this.timeDelta.current) {
            /* 
                override its body velocity to prevent tunneling as much as possible (via a broad phase query, 
                no narrow for now since it is a lot more computational overhead to do so for each dynamic body)
            */
            this.physics.overridePhysicsBody(joltBody, bodyVelocity, null, null, false, true);
        }
    }

    // copies the jolt body's transforms onto the three obj so both objs are synced
    private copyJoltTransformsToThree(joltBody: JOLT.Body, threeObj: THREE.Object3D): void {
        /*
            get the position and rot of the jolt body

            NOTE: do not garbage collect these values, they are a singular instance and will
            probably cause weird bugs if you mutate or destroy the position/rotation
        */
        const bodyPosJolt: JOLT.RVec3 = joltBody.GetPosition();
        const bodyRotJolt: JOLT.Quat = joltBody.GetRotation();

        // convert them into THREE position and rot classes
        const bodyPosThree: THREE.Vector3 = getThreeVec3(bodyPosJolt);
        const bodyRotThree: THREE.Quaternion = getThreeQuat(bodyRotJolt);

        /*
            Jolt returns world transforms; Three children use parent-local transforms. 
            convert back before the parent applies its scale.
        */
        if (threeObj.parent !== null) {
            // get the local pos in parent space
            threeObj.parent.worldToLocal(bodyPosThree);

            // get the local rot in parent space
            const parentRotation = new THREE.Quaternion();
            threeObj.parent.getWorldQuaternion(parentRotation);
            bodyRotThree.premultiply(parentRotation.invert());
        }

        // set the pos and quats
        threeObj.position.copy(bodyPosThree);
        threeObj.quaternion.copy(bodyRotThree);
    }

    /* 
        manually updates the jolt body connected to the given three body either through non physics means (e.g. changing pos 
        and rot directly) and/or by physics means (e.g. changing its velocity/angular velocity/force)

        we don't have to worry about the object rendering on the three js end as the threeToJolt update loop handles that
    */
    public updateThreeToJoltBody(
        obj: THREE.Object3D, 
        nonPhysics: {
            position: THREE.Vector3 | null, 
            rotation: THREE.Quaternion | null
        } | null,
        physics: {
            velocity: THREE.Vector3 | null,
            angularVelocity: THREE.Vector3 | null,
            force: THREE.Vector3 | null,
            narrowPhaseCheck: boolean,
            preserveGravity: boolean
        } | null
    ): void {
        // get the jolt body from the hash map 
        const joltBody: JOLT.Body | undefined = this.threeToJoltBodyHashMap.get(obj);
        if (joltBody === undefined) {
            console.warn("Physics body for the given three obj doesn't exist currently");
            return;
        }

        // update the physics body 

        // deal with non physics updates of the body here
        if (nonPhysics !== null) {
            // destructure the props from the non physics obj
            const {position, rotation} = nonPhysics;

            // get the position and rotation in jolt data types
            const posJolt: JOLT.RVec3 | null = (
                position === null ? 
                null :
                getJoltRVec3(position)
            );
            const rotJolt: JOLT.Quat | null = (
                rotation === null ? 
                null :
                getJoltQuat(rotation)
            );

            // update the physics body
            this.physics.overridePhysicsBodyNonPhysics(
                joltBody, 
                posJolt, 
                rotJolt,
            );
        }

        // deal with the physics update of the body here
        if (physics !== null) {
            // destructure the properties from the physics obj
            const {velocity, angularVelocity, force, narrowPhaseCheck: narrowCheck, preserveGravity} = physics;

            // get the velocity, angular velocity, and force represented as vec3's if they are not null
            const velocityJolt: JOLT.Vec3 | null = velocity === null ? null : getJoltVec3(velocity);
            const angularVelocityJolt: JOLT.Vec3 | null = angularVelocity === null ? null : getJoltVec3(angularVelocity);
            const forceJolt: JOLT.Vec3 | null = force === null ? null : getJoltVec3(force);

            // update the physics body
            this.physics.overridePhysicsBody(
                joltBody, 
                velocityJolt, 
                angularVelocityJolt,
                forceJolt,
                narrowCheck,
                preserveGravity
            );
        }
    }

    // pause physics for the given three obj (if it has a physics body)
    public pausePhysicsForThreeObj(threeObj: THREE.Object3D, partial: boolean): void {
        // get the jolt body from the hashmap
        const joltBody: JOLT.Body | undefined = this.threeToJoltBodyHashMap.get(threeObj);
        if (joltBody === undefined) {
            console.warn("Physics body for the given three obj doesn't exist currently");
            return;
        }

        // pause the physics body; choose whether to make it partial or not
        if (partial)
            // a partial pause means the body is kinematic - it still can have physics - applied to it
            this.physics.pausePhysicsBodyPartial(joltBody);
        else
            this.physics.pausePhysicsBody(joltBody);
    }

    // resume physics for the given three obj (if it has a physics body)
    public resumePhysicsForThreeObj(threeObj: THREE.Object3D): void {
        // get the jolt body from the hashmap
        const joltBody: JOLT.Body | undefined = this.threeToJoltBodyHashMap.get(threeObj);
        if (joltBody === undefined) {
            console.warn("Physics body for the given three obj doesn't exist currently");
            return;
        }

        // resume the physics body
        this.physics.resumePhysicsBody(joltBody);
    }

    // removes/adds the physics body associated with the three obj based on the passed boolean flag
    public togglePhysicsForThreeObj(threeObj: THREE.Object3D, remove: boolean): void {
        // get the jolt body from the hashmap
        const joltBody: JOLT.Body | undefined = this.threeToJoltBodyHashMap.get(threeObj);
        if (joltBody === undefined) {
            console.warn("Physics body for the given three obj doesn't exist currently");
            return;
        }

        if (remove)
            this.physics.removePhysicsBody(joltBody);
        else
            this.physics.addPhysicsBody(joltBody);
    }
}
