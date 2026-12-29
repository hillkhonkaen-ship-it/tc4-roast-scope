package com.tc4roast.scope;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import androidx.core.app.ActivityCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Capacitor plugin for Bluetooth Classic SPP (HC-05 / HC-06 / TC4-BT).
 * Zero third-party plugin dependencies.
 */
@CapacitorPlugin(
    name = "BluetoothClassic",
    permissions = {
        @Permission(alias = "btConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "btScan", strings = { Manifest.permission.BLUETOOTH_SCAN }),
        @Permission(alias = "btLegacy", strings = { Manifest.permission.BLUETOOTH, Manifest.permission.BLUETOOTH_ADMIN })
    }
)
public class BluetoothClassicPlugin extends Plugin {
    private static final String TAG = "BluetoothClassic";
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private BluetoothSocket socket;
    private InputStream inputStream;
    private OutputStream outputStream;
    private volatile boolean reading = false;

    private boolean hasBtPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ActivityCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT)
                == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    @PluginMethod
    public void listPairedDevices(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("btConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("btConnect", call, "pairedDevicesPermCallback");
            return;
        }
        returnPairedDevices(call);
    }

    @PermissionCallback
    private void pairedDevicesPermCallback(PluginCall call) {
        if (getPermissionState("btConnect") != PermissionState.GRANTED) {
            call.reject("กรุณาอนุญาตสิทธิ์ Bluetooth (Nearby Devices) ก่อนใช้งาน");
            return;
        }
        returnPairedDevices(call);
    }

    private void returnPairedDevices(PluginCall call) {
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null) {
            call.reject("อุปกรณ์นี้ไม่รองรับ Bluetooth");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("กรุณาเปิด Bluetooth บนมือถือก่อน");
            return;
        }
        if (!hasBtPermission()) {
            call.reject("ไม่มีสิทธิ์เข้าถึง Bluetooth");
            return;
        }

        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        JSArray devices = new JSArray();
        for (BluetoothDevice d : bonded) {
            JSObject obj = new JSObject();
            obj.put("name", d.getName() != null ? d.getName() : d.getAddress());
            obj.put("address", d.getAddress());
            devices.put(obj);
        }
        JSObject result = new JSObject();
        result.put("devices", devices);
        call.resolve(result);
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("address");
        if (address == null || address.isEmpty()) {
            call.reject("ไม่พบ MAC address ของอุปกรณ์ Bluetooth");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !hasBtPermission()) {
            requestPermissionForAlias("btConnect", call, "connectPermCallback");
            return;
        }
        doConnect(address, call);
    }

    @PermissionCallback
    private void connectPermCallback(PluginCall call) {
        if (!hasBtPermission()) {
            call.reject("กรุณาอนุญาตสิทธิ์ Bluetooth ก่อนเชื่อมต่อ");
            return;
        }
        doConnect(call.getString("address"), call);
    }

    private void doConnect(String address, PluginCall call) {
        closeSocket();
        executor.execute(() -> {
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null || !adapter.isEnabled()) {
                    call.reject("Bluetooth ปิดอยู่หรือไม่รองรับ");
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && ActivityCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_SCAN)
                    == PackageManager.PERMISSION_GRANTED) {
                    adapter.cancelDiscovery();
                }

                BluetoothDevice device = adapter.getRemoteDevice(address);
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                try {
                    socket.connect();
                } catch (IOException primaryErr) {
                    // Fallback RFCOMM channel 1 for HC-05 / HC-06 compatibility on some Android phones
                    Log.w(TAG, "Primary SPP connect failed, trying RFCOMM channel 1 fallback", primaryErr);
                    try {
                        socket.close();
                    } catch (IOException ignored) {}
                    try {
                        socket = (BluetoothSocket) device.getClass()
                            .getMethod("createRfcommSocket", int.class)
                            .invoke(device, 1);
                        socket.connect();
                    } catch (Exception fallbackErr) {
                        throw new IOException(primaryErr.getMessage(), fallbackErr);
                    }
                }

                inputStream = socket.getInputStream();
                outputStream = socket.getOutputStream();
                reading = true;

                JSObject res = new JSObject();
                res.put("connected", true);
                res.put("name", device.getName() != null ? device.getName() : address);
                call.resolve(res);

                startReadLoop();
            } catch (IOException | SecurityException e) {
                Log.e(TAG, "Connect failed", e);
                closeSocket();
                call.reject("เชื่อมต่อไม่สำเร็จ: " + e.getMessage());
            }
        });
    }

    private void startReadLoop() {
        byte[] buffer = new byte[1024];
        while (reading && inputStream != null) {
            try {
                int len = inputStream.read(buffer);
                if (len == -1) break;
                if (len > 0) {
                    String chunk = new String(buffer, 0, len, StandardCharsets.UTF_8);
                    JSObject payload = new JSObject();
                    payload.put("data", chunk);
                    notifyListeners("data", payload);
                }
            } catch (IOException e) {
                if (reading) {
                    Log.w(TAG, "Read ended", e);
                }
                break;
            }
        }
        reading = false;
        closeSocket();
        notifyListeners("disconnected", new JSObject());
    }

    @PluginMethod
    public void write(PluginCall call) {
        String data = call.getString("data");
        if (data == null || outputStream == null) {
            call.reject("ยังไม่ได้เชื่อมต่อ Bluetooth");
            return;
        }
        try {
            outputStream.write(data.getBytes(StandardCharsets.UTF_8));
            outputStream.flush();
            call.resolve();
        } catch (IOException e) {
            call.reject("ส่งข้อมูลไม่สำเร็จ: " + e.getMessage());
        }
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        reading = false;
        closeSocket();
        call.resolve();
    }

    private void closeSocket() {
        reading = false;
        try {
            if (inputStream != null) inputStream.close();
        } catch (IOException ignored) {}
        try {
            if (outputStream != null) outputStream.close();
        } catch (IOException ignored) {}
        try {
            if (socket != null) socket.close();
        } catch (IOException ignored) {}
        inputStream = null;
        outputStream = null;
        socket = null;
    }

    @Override
    protected void handleOnDestroy() {
        closeSocket();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
