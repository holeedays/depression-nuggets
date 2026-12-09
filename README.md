# DEPRESSION NUGGETS

## General Description

This is a very simple physics simulation/sandbox utilizing **jolt physics** *(WASM compiled version for js)* and **three.js** made to run on the web.

Mouse and keyboard and VR controllers are possible ways to interact with the environment, more on that in the gameplay description.

## Gameplay

You will spawn in a room comprised of many different physics objects that you can grab and throw. 

To move around or interact with these objects, you can use mouse and keyboard or VR controllers.

For mouse and keyboard:
- **WASD** and **Arrow Keys** are the primary keys for moving
    - You can also press the **left shift key** to sprint 
- The mouse is used for looking around and to interact with objects
    - You might notice a crosshair in the middle of the screen, that crosshair will darken whenever the player is looking at an interactable object. Press the **left mouse button** to pick up the item and press it again to drop the item

For VR controllers:
- The **primary trigger keys** on both left and right controllers are for picking up things
    - When in VR view, you'll notice that the crosshair doesn't exist anymore and is instead replaced by 2 yellow rays coming from each controller. Whatever you point at with that ray will be the item you can pick up
    - Do note that this isn't a toggle action like with mouse. You must hold the trigger to pick up the item. Releasing it will drop the item
    - If one controller is picking up an object and the other controller tries to picks up the object. The latest controller to interact with that item will take the item
    - When you are picking up an item, the vertical axis of the **joystick** of that respective controller will be used to move the object away and towards you. This overrides any controls mapped to that vertical axis previously until you drop your item
- The **left joytstick** is used for moving the player 
    - As mentioned before, picking up an item will affect the vertical axis of that joystick 
- The **right joystick** used for rotating the player horizontally
    - The horizontal axis of the joystick is the only axis that causes any rotation. Because of this, when interacting with an object with the right controller, the vertical axis is free to be used to move the picked up object away and towards the player

## Setup
1. Set up an virtual environment (or not, up to the user)
```
python -m venv venv

// or 'python3 -m venv venv' if you're on mac
```
2. Run the environment
```
// git bash
source venv/scripts/activate

// bash
source venv/bin/activate

// powershell
venv/scripts/activate
```
3. Install the requirements
```
pip install requirements.txt
```
4. Go into the main directory
```
cd depression_nuggets/
```
5. Create an .env and add the following variable in it
```
SECRET_KEY=
```
6. To generate the value for this var run the following line in the command prompt and copy the key that is printed to the SECRET_KEY var
```
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```
7. Transpile typescript code to js 
```
npx tsc 
```
8. Start the server
```
python manage.py runserver

// or 'python3 manage.py runserver'
```

## Notes
- Do note that the VR setup doesn't actually work with meta quest if you use middleware *(e.g. through **SteamVR** or **Meta Horizon Link**)*
    - This is a known issue with chrome *(and edge since they share the same engine and WEBGL implementation)* 
    - To avoid having a headache, it's advised to host a local server through something like **port forwarding** or **dev tunnels** to join it through the native browser on the VR directly