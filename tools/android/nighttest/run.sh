#!/bin/bash
# installs the test copy on the emulator, accepts Google's terms, runs NightTestActivity twice (noon and 10 pm on the phone's
# clock, India) and collects its pictures. Names: <noon|10pm>-<build77 way|build78 way>-<step>
P=in.roninwb.twa; O=/tmp/night; mkdir -p $O
adb root; sleep 3; adb wait-for-device
adb install -r -g "$1" || exit 1
adb shell appops set $P android:mock_location allow
adb shell settings put global auto_time 0; adb shell setprop persist.sys.timezone Asia/Kolkata
adb emu geo fix 88.3426 22.5448
run() {   # $1 = name, $2 = hh:mm
  adb shell am force-stop $P; adb shell "date $(TZ=Asia/Kolkata date +%m%d)$2"; adb shell date
  adb logcat -c; adb shell am start -W -n $P/.NightTestActivity --es when $1
  for i in $(seq 1 15); do
    sleep 4
    adb logcat -d -s RwbNight | grep -q "terms true" && break
    adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml $O/u.xml >/dev/null 2>&1
    python3 - <<'PY'
import re,subprocess
s=open('/tmp/night/u.xml',encoding='utf8').read()
print(re.findall(r'text="([^"]+)"',s)[:12])
for t in ('I accept','Accept','OK','Got it','I agree','Wait','Close app'):
    m=re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'%re.escape(t),s,re.I)
    if m:
        a=list(map(int,m.groups())); subprocess.run(['adb','shell','input','tap',str((a[0]+a[2])//2),str((a[1]+a[3])//2)]); print('tapped',t); break
PY
  done
  for i in $(seq 1 70); do sleep 4; adb logcat -d -s RwbNight | grep -q "ALL DONE" && break; done
  adb logcat -d -s RwbNight RwbCar | tee -a $O/result.txt
}
run noon 1200
run 10pm 2200
adb pull /sdcard/Android/data/$P/files $O/pics; rm -f $O/u.xml
true
