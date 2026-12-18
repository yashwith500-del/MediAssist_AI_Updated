
import serial
import json
import time

PORT = "COM5"
BAUD_RATE = 9600

arduino = None

try:
    print("Connecting to MediAssist Arduino...")

    arduino = serial.Serial(
        PORT,
        BAUD_RATE,
        timeout=2
    )

    time.sleep(2)

    print("Arduino connected!")
    print("Waiting for sensor readings...\n")

    while True:
        line = arduino.readline().decode(
            "utf-8",
            errors="ignore"
        ).strip()

        if not line:
            continue

        try:
            data = json.loads(line)

            if data.get("type") == "vitals":
                print("MediAssist Live Data")
                print("--------------------")
                print("Sensor:", data["heart_sensor"])
                print("Finger:", data["finger_detected"])
                print("Heart rate:", data["heart_rate_bpm"], "BPM")
                print("SpO2:", data["spo2_percent"])
                print("--------------------\n")

        except json.JSONDecodeError:
            print("Ignoring:", line)

except serial.SerialException as error:
    print("Serial connection error:", error)

except KeyboardInterrupt:
    print("\nTest stopped.")

finally:
    if arduino and arduino.is_open:
        arduino.close()
        print("Arduino disconnected.")
