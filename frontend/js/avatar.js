const stage = document.getElementById("avatar-stage");
const canvas = document.getElementById("avatar-canvas");

async function startAvatar() {
    if (!stage || !canvas) return;

    let THREE;
    try {
        THREE = await import("https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js");
    } catch (error) {
        const fallback = document.createElement("div");
        fallback.className = "avatar-fallback";
        fallback.textContent = "The 3D engine could not load. Check your internet connection; text chat and supported voice features can still work.";
        stage.appendChild(fallback);
        console.error("Three.js could not load:", error);
        return;
    }

    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch (error) {
        const fallback = document.createElement("div");
        fallback.className = "avatar-fallback";
        fallback.textContent = "Your browser or graphics device could not start the 3D view. Text chat and voice features can still work.";
        stage.appendChild(fallback);
        console.error("3D renderer unavailable:", error);
    }

    if (renderer) {
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
        camera.position.set(0, 0.05, 5.1);
        camera.lookAt(0, -0.08, 0);

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        scene.add(new THREE.HemisphereLight(0x9cefff, 0x07111f, 2.0));
        const keyLight = new THREE.PointLight(0x53efff, 36, 12);
        keyLight.position.set(-2.3, 2.1, 3.4);
        scene.add(keyLight);
        const rimLight = new THREE.PointLight(0x426fff, 30, 10);
        rimLight.position.set(2.4, 0.2, -2.3);
        scene.add(rimLight);
        const faceLight = new THREE.PointLight(0xb5ffff, 10, 7);
        faceLight.position.set(0, 0.6, 3.5);
        scene.add(faceLight);

        const avatar = new THREE.Group();
        scene.add(avatar);

        const hologramMaterial = new THREE.MeshPhysicalMaterial({
            color: 0x43cfe4,
            metalness: 0.32,
            roughness: 0.28,
            transparent: true,
            opacity: 0.84,
            emissive: 0x063d58,
            emissiveIntensity: 0.75,
            clearcoat: 0.9,
            clearcoatRoughness: 0.2
        });
        const edgeMaterial = new THREE.MeshStandardMaterial({
            color: 0x79f5f2,
            metalness: 0.18,
            roughness: 0.22,
            emissive: 0x24cfe3,
            emissiveIntensity: 1.1
        });
        const darkMaterial = new THREE.MeshStandardMaterial({
            color: 0x071521,
            metalness: 0.25,
            roughness: 0.3,
            emissive: 0x062a3c,
            emissiveIntensity: 0.6
        });

        // Bust and shoulders.
        const torso = new THREE.Mesh(new THREE.SphereGeometry(0.98, 48, 36), hologramMaterial);
        torso.scale.set(1.02, 0.67, 0.48);
        torso.position.set(0, -1.04, -0.02);
        avatar.add(torso);

        const chestPanel = new THREE.Mesh(new THREE.SphereGeometry(0.55, 40, 28), darkMaterial);
        chestPanel.scale.set(0.9, 0.52, 0.16);
        chestPanel.position.set(0, -1.02, 0.43);
        avatar.add(chestPanel);

        const chestSymbol = new THREE.Group();
        const vertical = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.34, 0.035), edgeMaterial);
        const horizontal = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.035), edgeMaterial);
        chestSymbol.add(vertical, horizontal);
        chestSymbol.position.set(0, -1.02, 0.54);
        avatar.add(chestSymbol);

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 0.5, 40), hologramMaterial);
        neck.position.set(0, -0.37, 0);
        avatar.add(neck);

        // Face group: original low-poly/smooth procedural geometry, no external model asset.
        const headGroup = new THREE.Group();
        headGroup.position.set(0, 0.55, 0.02);
        avatar.add(headGroup);

        const head = new THREE.Mesh(new THREE.SphereGeometry(0.77, 56, 48), hologramMaterial);
        head.scale.set(0.78, 1.04, 0.7);
        headGroup.add(head);

        const hairMaterial = new THREE.MeshStandardMaterial({
            color: 0x102a43,
            metalness: 0.42,
            roughness: 0.32,
            transparent: true,
            opacity: 0.95,
            emissive: 0x092b43,
            emissiveIntensity: 0.65
        });
        const hairCap = new THREE.Mesh(
            new THREE.SphereGeometry(0.775, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.52),
            hairMaterial
        );
        hairCap.scale.set(0.81, 1.05, 0.72);
        hairCap.position.y = 0.025;
        headGroup.add(hairCap);

        const earGeometry = new THREE.SphereGeometry(0.14, 24, 20);
        for (const side of [-1, 1]) {
            const ear = new THREE.Mesh(earGeometry, hologramMaterial);
            ear.scale.set(0.65, 1.18, 0.55);
            ear.position.set(side * 0.59, -0.03, -0.01);
            headGroup.add(ear);
        }

        const eyeGeometry = new THREE.SphereGeometry(0.092, 28, 20);
        const pupilGeometry = new THREE.SphereGeometry(0.044, 24, 18);
        const eyes = [];
        for (const side of [-1, 1]) {
            const eyeGroup = new THREE.Group();
            eyeGroup.position.set(side * 0.235, 0.13, 0.48);
            const eye = new THREE.Mesh(eyeGeometry, edgeMaterial);
            eye.scale.set(1.16, 0.72, 0.5);
            const pupil = new THREE.Mesh(pupilGeometry, darkMaterial);
            pupil.position.set(0, 0, 0.068);
            eyeGroup.add(eye, pupil);
            headGroup.add(eyeGroup);
            eyes.push(eyeGroup);
        }

        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 20), hologramMaterial);
        nose.scale.set(0.58, 1.2, 0.65);
        nose.position.set(0, -0.12, 0.53);
        headGroup.add(nose);

        const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 18), darkMaterial);
        mouth.scale.set(1.18, 0.17, 0.24);
        mouth.position.set(0, -0.42, 0.49);
        headGroup.add(mouth);

        const lowerLip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), edgeMaterial);
        lowerLip.scale.set(1.1, 0.12, 0.15);
        lowerLip.position.set(0, -0.46, 0.50);
        headGroup.add(lowerLip);

        // Floating holographic orbital rings.
        const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x37ddec, transparent: true, opacity: 0.48 });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.008, 8, 120), ringMaterial);
        ring.rotation.x = Math.PI * 0.38;
        ring.position.y = -0.52;
        avatar.add(ring);
        const halo = new THREE.Mesh(
            new THREE.TorusGeometry(0.93, 0.006, 8, 100),
            new THREE.MeshBasicMaterial({ color: 0x497fff, transparent: true, opacity: 0.36 })
        );
        halo.rotation.x = Math.PI * 0.64;
        halo.position.y = 0.02;
        avatar.add(halo);

        // Small floating particles around the bust.
        const particlePositions = [];
        for (let i = 0; i < 80; i += 1) {
            const angle = Math.random() * Math.PI * 2;
            const radius = 1.2 + Math.random() * 0.8;
            particlePositions.push(
                Math.cos(angle) * radius,
                -0.5 + Math.random() * 2.1,
                (Math.random() - 0.5) * 0.8
            );
        }
        const particleGeometry = new THREE.BufferGeometry();
        particleGeometry.setAttribute("position", new THREE.Float32BufferAttribute(particlePositions, 3));
        const particles = new THREE.Points(
            particleGeometry,
            new THREE.PointsMaterial({ color: 0x69eefa, size: 0.018, transparent: true, opacity: 0.68 })
        );
        avatar.add(particles);

        let speaking = false;
        let listening = false;
        let lastBlink = 0;
        let blinkStart = -1;
        const clock = new THREE.Clock();

        function resizeRenderer() {
            const width = Math.max(1, stage.clientWidth);
            const height = Math.max(1, stage.clientHeight);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        }
        resizeRenderer();

        if ("ResizeObserver" in window) {
            const observer = new ResizeObserver(resizeRenderer);
            observer.observe(stage);
        } else {
            window.addEventListener("resize", resizeRenderer);
        }

        function animate() {
            const delta = clock.getDelta();
            const elapsed = clock.elapsedTime;
            avatar.rotation.y = Math.sin(elapsed * 0.42) * 0.12;
            headGroup.rotation.y = Math.sin(elapsed * 0.55) * 0.055;
            headGroup.rotation.x = Math.sin(elapsed * 0.7) * 0.018;
            headGroup.position.y = 0.55 + Math.sin(elapsed * 1.15) * 0.025;
            ring.rotation.z += delta * 0.12;
            halo.rotation.z -= delta * 0.08;
            particles.rotation.y += delta * 0.025;

            if (speaking) {
                mouth.scale.y = 0.17 + Math.abs(Math.sin(elapsed * 13)) * 0.42;
                lowerLip.position.y = -0.46 - Math.abs(Math.sin(elapsed * 13)) * 0.035;
            } else {
                mouth.scale.y += (0.17 - mouth.scale.y) * 0.2;
                lowerLip.position.y += (-0.46 - lowerLip.position.y) * 0.2;
            }

            if (elapsed - lastBlink > 3.2 + Math.random() * 2.2 && blinkStart < 0) {
                blinkStart = elapsed;
                lastBlink = elapsed;
            }
            if (blinkStart >= 0) {
                const blinkProgress = elapsed - blinkStart;
                const blinkScale = blinkProgress < 0.12 ? 1 - blinkProgress / 0.12 : Math.min(1, (blinkProgress - 0.12) / 0.12);
                eyes.forEach(eye => { eye.scale.y = Math.max(0.08, blinkScale); });
                if (blinkProgress > 0.25) {
                    eyes.forEach(eye => { eye.scale.y = 1; });
                    blinkStart = -1;
                }
            }

            renderer.render(scene, camera);
            requestAnimationFrame(animate);
        }
        animate();

        window.MediAssistAvatar = {
            setState(state) {
                speaking = state === "speaking";
                listening = state === "listening";
                avatar.scale.setScalar(listening ? 1.015 : 1);
                if (state === "idle") {
                    speaking = false;
                    listening = false;
                    avatar.scale.setScalar(1);
                }
            }
        };
    }
}

startAvatar();
