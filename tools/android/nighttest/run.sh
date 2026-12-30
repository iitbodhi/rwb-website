#!/bin/bash
# installs the test copy on the emulator, accepts Google's terms, runs NightTestActivity and collects its pictures
P=in.roninwb.twa; O=/tmp/night; mkdir -p $O
adb install -r -g "$1" || exit 1
adb shell appops set $P android:mock_location allow
adb emu geo fix 88.3426 22.5448
adb logcat -c
adb shell am start -W -n $P/.NightTestActivity
for i in $(seq 1 15); do
  sleep 4
  adb logcat -d -s RwbNight | grep -q "terms true" && break
  adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml $O/u.xml >/dev/null 2>&1
  python3 - <<'PY'
import re,subprocess
s=open('/tmp/night/u.xml',encoding='utf8').read()
print(re.findall(r'text="([^"]+)"',s)[:12])
for t in ('I accept','Accept','ACCEPT','OK','Got it','GOT IT','I agree','Wait','Close app'):
    m=re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'%re.escape(t),s,re.I)
    if m:
        a=list(map(int,m.groups())); subprocess.run(['adb','shell','input','tap',str((a[0]+a[2])//2),str((a[1]+a[3])//2)]); print('tapped',t); break
PY
done
adb exec-out screencap -p > $O/phone.png
for i in $(seq 1 100); do sleep 4; adb logcat -d -s RwbNight | grep -q "ALL DONE" && break; done
adb logcat -d -s RwbNight RwbCar | tee $O/result.txt
adb logcat -d | grep -i -E "Authorization failure|Google Maps Android API|FATAL|AndroidRuntime|API key" | sed -E 's/AIza[0-9A-Za-z_-]+/<key>/g' | head -40 >> $O/result.txt
adb pull /sdcard/Android/data/$P/files $O/pics; rm -f $O/u.xml
true
