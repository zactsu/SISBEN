#ifndef HTML_PAGE_H
#define HTML_PAGE_H

#include <pgmspace.h>

// Self-contained Local Dashboard (Zero external CDNs, zero external APIs, pure monitoring)
const char HTML_INDEX_PAGE[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart Watt Meter — PZEM-004T v4.0</title>
<style>
:root{--bg:#090d16;--card:#111827;--border:#1f2937;--text:#f3f4f6;--muted:#9ca3af;--accent:#38bdf8;--ok:#10b981;--warn:#f59e0b;--danger:#ef4444}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--text);line-height:1.45;padding:16px}
.wrap{max-width:1080px;margin:0 auto}
header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;padding-bottom:14px;border-bottom:1px solid var(--border);margin-bottom:16px}
h1{font-size:1.25rem;font-weight:700;letter-spacing:-0.01em}
.sub{font-size:0.82rem;color:var(--muted)}
.nav{display:flex;gap:8px;align-items:center}
.pill{font-size:0.78rem;padding:4px 10px;border-radius:999px;background:#1e293b;color:var(--accent);border:1px solid #334155}
.btn{display:inline-flex;align-items:center;justify-content:center;padding:8px 14px;border-radius:8px;border:1px solid var(--border);background:#1e293b;color:var(--text);font-size:0.85rem;font-weight:600;cursor:pointer;text-decoration:none}
.btn:hover{background:#273449}
.btn-primary{background:#0284c7;border-color:#0284c7;color:#fff}
.btn-primary:hover{background:#0369a1}
.btn-danger{background:#991b1b;border-color:#dc2626;color:#fff}
.btn-danger:hover{background:#b91c1c}
.banner{display:none;padding:12px 14px;border-radius:10px;margin-bottom:16px;font-weight:600;font-size:0.9rem;border:1px solid}
.banner.show{display:block}
.banner.danger{background:rgba(239,68,68,.15);border-color:var(--danger);color:#fecaca}
.banner.ok{background:rgba(16,185,129,.12);border-color:var(--ok);color:#a7f3d0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin-bottom:16px}
.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:14px}
.k{font-size:0.78rem;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.v{font-size:1.65rem;font-weight:700;margin-top:6px;font-variant-numeric:tabular-nums}
.u{font-size:0.9rem;color:var(--muted);font-weight:500;margin-left:4px}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin-bottom:16px}
.bar-bg{height:12px;background:#1f2937;border-radius:999px;overflow:hidden;display:flex;margin:10px 0}
.bar-p{background:var(--ok);height:100%}
.bar-q{background:var(--warn);height:100%}
label{display:block;font-size:0.8rem;color:var(--muted);margin-bottom:4px;margin-top:10px}
input{width:100%;padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#0b1220;color:var(--text);font-size:0.9rem}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.note{font-size:0.78rem;color:var(--muted);margin-top:8px}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>Smart Watt Meter (PZEM-004T v4.0)</h1>
      <div class="sub">Pure Monitoring Local Webserver &bull; <span id="devId">wattmeter-pzem-01</span> &bull; Updated: <span id="lastUpd">--</span></div>
    </div>
    <div class="nav">
      <span class="pill" id="netPill">Connecting...</span>
      <a class="btn btn-primary" href="/update">Web OTA (/update)</a>
    </div>
  </header>

  <div id="alertBox" class="banner"></div>

  <div class="grid">
    <div class="card"><div class="k">Voltage (V)</div><div class="v"><span id="mV">--</span><span class="u">V</span></div></div>
    <div class="card"><div class="k">Current (I)</div><div class="v"><span id="mI">--</span><span class="u">A</span></div></div>
    <div class="card"><div class="k">Active Power (P)</div><div class="v"><span id="mP">--</span><span class="u">W</span></div></div>
    <div class="card"><div class="k">Apparent Power (S)</div><div class="v"><span id="mS">--</span><span class="u">VA</span></div></div>
    <div class="card"><div class="k">Reactive Power (Q)</div><div class="v"><span id="mQ">--</span><span class="u">VAR</span></div></div>
    <div class="card"><div class="k">Power Factor (PF)</div><div class="v"><span id="mPF">--</span><span class="u">cos&phi;</span></div></div>
    <div class="card"><div class="k">Cumulative Energy (E)</div><div class="v"><span id="mE">--</span><span class="u">kWh</span></div></div>
    <div class="card"><div class="k">Frequency (f)</div><div class="v"><span id="mF">--</span><span class="u">Hz</span></div></div>
  </div>

  <div class="row">
    <div class="card">
      <div class="k">Power Composition &amp; Billing</div>
      <div class="v" id="mCost">Rp 0</div>
      <div class="sub">Tariff: Rp <span id="mTariff">1444.70</span> / kWh &bull; Uptime: <span id="mUptime">0s</span></div>
      <div class="bar-bg">
        <div id="barP" class="bar-p" style="width:0%"></div>
        <div id="barQ" class="bar-q" style="width:0%"></div>
      </div>
      <div class="sub">Active (P) vs Reactive (Q) within Apparent Power (S)</div>
      <div class="actions" id="resetWrap" style="display:none">
        <button class="btn btn-danger" type="button" onclick="confirmResetKwh()">Reset kWh Counter</button>
      </div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div class="k">NVS Settings &amp; Wi-Fi Provisioning</div>
        <button id="btnLock" class="btn" type="button" style="display:none;padding:4px 10px;font-size:0.76rem" onclick="lockAdmin()">Kunci</button>
      </div>

      <div id="pinGate">
        <p class="note" style="margin-top:10px">Pengaturan dikunci. Masukkan PIN Admin untuk mengubah NVS, Wi-Fi, atau Reset kWh.</p>
        <form onsubmit="unlockAdmin(event)">
          <label>Admin PIN</label>
          <input id="inPin" type="password" inputmode="numeric" maxlength="32" placeholder="Masukkan PIN Admin" required>
          <div class="actions">
            <button class="btn btn-primary" type="submit">Buka Kunci</button>
          </div>
          <div class="note" id="pinNote"></div>
        </form>
      </div>

      <form id="settingsForm" style="display:none" onsubmit="saveSettings(event)">
        <label>Tariff (Rp / kWh)</label>
        <input id="inTariff" type="number" step="0.01" min="0" required>
        <label>Voltage Max Threshold Vmax (V)</label>
        <input id="inVmax" type="number" step="0.1" min="100" required>
        <label>Current Max Threshold Imax (A)</label>
        <input id="inImax" type="number" step="0.1" min="0.5" required>
        <label>Wi-Fi SSID (biarkan jika tidak ganti Wi-Fi)</label>
        <input id="inSsid" type="text" maxlength="63" placeholder="SSID">
        <label>Wi-Fi Password (kosongkan jika tidak ganti password)</label>
        <input id="inPass" type="password" maxlength="63" placeholder="Kosongkan agar password lama tetap tersimpan">
        <div class="actions">
          <button class="btn btn-primary" type="submit">Save to NVS</button>
        </div>
        <div class="note" id="saveNote"></div>
      </form>
    </div>
  </div>
</div>

<script>
function fmt(n,d){return Number.isFinite(n)?n.toFixed(d):'--';}
function fmtIdr(n){return 'Rp '+Math.round(n||0).toLocaleString('id-ID');}
function showMsg(txt,isErr){
  const b=document.getElementById('alertBox');
  b.className='banner show '+(isErr?'danger':'ok');
  b.textContent=txt;
}
async function loadMetrics(){
  try{
    const r=await fetch('/api/metrics',{cache:'no-store'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const d=await r.json();
    const e=d.electrical||{};
    const b=d.billing||{};
    const a=d.alert_status||{};
    document.getElementById('devId').textContent=d.device_id||'wattmeter-pzem-01';
    document.getElementById('lastUpd').textContent=new Date().toLocaleTimeString();
    document.getElementById('mV').textContent=fmt(e.voltage_v,1);
    document.getElementById('mI').textContent=fmt(e.current_a,2);
    document.getElementById('mP').textContent=fmt(e.active_power_w,1);
    document.getElementById('mS').textContent=fmt(e.apparent_power_va,1);
    document.getElementById('mQ').textContent=fmt(e.reactive_power_var,1);
    document.getElementById('mPF').textContent=fmt(e.power_factor,2);
    document.getElementById('mE').textContent=fmt(e.energy_kwh,3);
    document.getElementById('mF').textContent=fmt(e.frequency_hz,1);
    document.getElementById('mCost').textContent=fmtIdr(b.estimated_cost_idr);
    document.getElementById('mTariff').textContent=fmt(b.tariff_per_kwh,2);
    document.getElementById('mUptime').textContent=(d.uptime_sec||0)+'s';
    const s=Math.max(e.apparent_power_va||0,0.001);
    const pPct=Math.min(100,Math.max(0,((e.active_power_w||0)/s)*100));
    const qPct=Math.min(100-pPct,Math.max(0,((e.reactive_power_var||0)/s)*100));
    document.getElementById('barP').style.width=pPct.toFixed(1)+'%';
    document.getElementById('barQ').style.width=qPct.toFixed(1)+'%';
    const st=a.status||'NORMAL';
    if(a.sensor_connected===false){
      showMsg('WARNING: Sensor PZEM-004T TIDAK TERDETEKSI! Cek kabel TX->GPIO18, RX->GPIO19, 5V/GND, dan AC 220V.',true);
    }else if(st==='OVER_VOLTAGE'||st==='OVER_CURRENT'){
      showMsg('WARNING: '+st+' detected on PZEM-004T!',true);
    }else{
      const box=document.getElementById('alertBox');
      if(box.textContent.startsWith('WARNING:')) box.className='banner';
    }
    document.getElementById('netPill').textContent='RSSI '+d.rssi+' dBm';
  }catch(err){
    document.getElementById('netPill').textContent='Disconnected';
  }
}
let origSsid='';
let adminPin=sessionStorage.getItem('esp_admin_pin')||'';
function applyAdminUi(){
  const ok=adminPin.length>0;
  document.getElementById('pinGate').style.display=ok?'none':'block';
  document.getElementById('settingsForm').style.display=ok?'block':'none';
  document.getElementById('btnLock').style.display=ok?'inline-flex':'none';
  document.getElementById('resetWrap').style.display=ok?'flex':'none';
}
async function unlockAdmin(ev){
  ev.preventDefault();
  const pin=document.getElementById('inPin').value.trim();
  const note=document.getElementById('pinNote');
  note.textContent='Memeriksa PIN...';
  try{
    const r=await fetch('/api/verify-pin',{method:'POST',headers:{'X-Admin-Pin':pin}});
    if(r.ok){
      adminPin=pin;
      sessionStorage.setItem('esp_admin_pin',pin);
      document.getElementById('inPin').value='';
      note.textContent='';
      applyAdminUi();
      showMsg('Mode Admin aktif — pengaturan NVS & Reset kWh terbuka.',false);
    }else{
      note.textContent='PIN salah. Coba lagi.';
    }
  }catch(e){
    note.textContent='Gagal terhubung ke ESP32.';
  }
}
function lockAdmin(){
  adminPin='';
  sessionStorage.removeItem('esp_admin_pin');
  applyAdminUi();
  showMsg('Pengaturan dikunci kembali.',false);
}
async function loadSettings(){
  try{
    const r=await fetch('/api/settings',{cache:'no-store'});
    if(!r.ok) return;
    const s=await r.json();
    document.getElementById('inTariff').value=s.tariff_per_kwh??1444.70;
    document.getElementById('inVmax').value=s.v_max??240.0;
    document.getElementById('inImax').value=s.i_max??16.0;
    origSsid=s.wifi_ssid||'';
    document.getElementById('inSsid').value=origSsid;
  }catch(e){}
}
async function saveSettings(ev){
  ev.preventDefault();
  const body={
    tariff_per_kwh:parseFloat(document.getElementById('inTariff').value),
    v_max:parseFloat(document.getElementById('inVmax').value),
    i_max:parseFloat(document.getElementById('inImax').value)
  };
  const ssid=document.getElementById('inSsid').value.trim();
  const pass=document.getElementById('inPass').value;
  if(ssid.length>0 && (ssid!==origSsid || pass.length>0)){
    body.wifi_ssid=ssid;
    if(pass.length>0){body.wifi_password=pass;}
  }
  const r=await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json','X-Admin-Pin':adminPin},body:JSON.stringify(body)});
  if(r.status===401){lockAdmin();showMsg('PIN tidak valid. Silakan buka kunci lagi.',true);return;}
  const res=await r.json();
  if(res.ok && body.wifi_ssid){origSsid=body.wifi_ssid;}
  document.getElementById('saveNote').textContent=res.message||'Saved to NVS.';
  showMsg(res.message||'Settings saved to NVS.',!res.ok);
}
async function confirmResetKwh(){
  if(!confirm('Reset cumulative kWh energy counter on PZEM-004T to 0.000 kWh?')) return;
  const r=await fetch('/api/reset-kwh',{method:'POST',headers:{'X-Admin-Pin':adminPin}});
  if(r.status===401){lockAdmin();showMsg('PIN tidak valid. Silakan buka kunci lagi.',true);return;}
  const res=await r.json();
  showMsg(res.message||'kWh reset queued.',!res.ok);
  setTimeout(loadMetrics,1500);
}
applyAdminUi();
loadSettings();
loadMetrics();
setInterval(loadMetrics,10000);
</script>
</body>
</html>
)rawliteral";

const char HTML_OTA_PAGE[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Web OTA Firmware Update — Smart Watt Meter</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#090d16;color:#f3f4f6;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:16px;margin:0}
.card{width:100%;max-width:460px;background:#111827;border:1px solid #1f2937;border-radius:14px;padding:22px}
h1{font-size:1.2rem;margin:0 0 8px}
p{color:#9ca3af;font-size:0.88rem;margin:0 0 16px}
input[type=file]{width:100%;padding:12px;border:1px dashed #334155;border-radius:10px;background:#0b1220;color:#e5e7eb;margin-bottom:14px}
.row{display:flex;gap:10px}
.btn{flex:1;padding:10px 14px;border-radius:8px;border:1px solid #1f2937;background:#1e293b;color:#f3f4f6;font-weight:600;cursor:pointer;text-align:center;text-decoration:none;font-size:0.9rem}
.btn-primary{background:#0284c7;border-color:#0284c7}
.prog-bg{height:10px;background:#1f2937;border-radius:999px;overflow:hidden;margin-top:16px}
.prog{height:100%;width:0%;background:#10b981;transition:width .15s}
#status{margin-top:10px;font-size:0.85rem;color:#93c5fd}
</style>
</head>
<body>
<div class="card">
  <h1>Web OTA Firmware Update</h1>
  <div id="otaPinGate">
    <p>Halaman Web OTA dikunci. Masukkan <strong>Admin PIN</strong> terlebih dahulu untuk mengupload firmware (<code>.bin</code>).</p>
    <form onsubmit="unlockOta(event)">
      <input id="otaPin" type="password" inputmode="numeric" placeholder="Masukkan Admin PIN" style="width:100%;padding:10px;border:1px solid #334155;border-radius:10px;background:#0b1220;color:#e5e7eb;margin-bottom:12px;box-sizing:border-box" required>
      <div class="row">
        <a class="btn" href="/">Back to Monitor</a>
        <button class="btn btn-primary" type="submit">Buka Kunci OTA</button>
      </div>
    </form>
    <div id="otaPinErr" style="margin-top:10px;font-size:0.85rem;color:#fca5a5"></div>
  </div>
  <div id="otaUploadWrap" style="display:none">
    <p>Select compiled ESP32 firmware binary (<code>.bin</code>) to flash wirelessly over local Wi-Fi.</p>
    <form id="otaForm" onsubmit="uploadBin(event)">
      <input id="binFile" type="file" accept=".bin" required>
      <div class="row">
        <a class="btn" href="/">Back to Monitor</a>
        <button class="btn btn-primary" type="submit" id="btnUpload">Upload &amp; Flash</button>
      </div>
    </form>
    <div class="prog-bg"><div id="prog" class="prog"></div></div>
    <div id="status">Idle — ready for .bin firmware file.</div>
  </div>
</div>
<script>
let otaAdminPin='';
async function verifyAndShowOta(pin){
  if(!pin) return false;
  try{
    const r=await fetch('/api/verify-pin',{method:'POST',headers:{'X-Admin-Pin':pin}});
    if(r.ok){
      otaAdminPin=pin;
      sessionStorage.setItem('esp_admin_pin',pin);
      document.getElementById('otaPinGate').style.display='none';
      document.getElementById('otaUploadWrap').style.display='block';
      return true;
    }
  }catch(e){}
  return false;
}
async function unlockOta(ev){
  ev.preventDefault();
  const pin=document.getElementById('otaPin').value.trim();
  const errEl=document.getElementById('otaPinErr');
  errEl.textContent='Memeriksa PIN...';
  const ok=await verifyAndShowOta(pin);
  if(!ok){errEl.textContent='PIN salah. Upload OTA ditolak.';}
}
(function(){
  const saved=sessionStorage.getItem('esp_admin_pin')||'';
  if(saved){verifyAndShowOta(saved);}
})();
function uploadBin(ev){
  ev.preventDefault();
  if(!otaAdminPin){
    document.getElementById('otaPinGate').style.display='block';
    document.getElementById('otaUploadWrap').style.display='none';
    return;
  }
  const file=document.getElementById('binFile').files[0];
  if(!file) return;
  if(!file.name.toLowerCase().endsWith('.bin')){
    document.getElementById('status').textContent='Error: Please choose a valid .bin file.';
    return;
  }
  const btn=document.getElementById('btnUpload');
  btn.disabled=true;
  const fd=new FormData();
  fd.append('update',file,file.name);
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/update',true);
  xhr.setRequestHeader('X-Admin-Pin',otaAdminPin);
  xhr.upload.onprogress=function(e){
    if(e.lengthComputable){
      const pct=Math.round((e.loaded/e.total)*100);
      document.getElementById('prog').style.width=pct+'%';
      document.getElementById('status').textContent='Uploading firmware: '+pct+'%';
    }
  };
  xhr.onload=function(){
    if(xhr.status===200){
      document.getElementById('prog').style.width='100%';
      document.getElementById('status').textContent='Flash complete! ESP32 is rebooting...';
      setTimeout(function(){window.location.href='/';},6000);
    }else{
      btn.disabled=false;
      document.getElementById('status').textContent='Update failed ('+xhr.status+'): '+xhr.responseText;
    }
  };
  xhr.onerror=function(){
    btn.disabled=false;
    document.getElementById('status').textContent='Network error during OTA upload.';
  };
  xhr.send(fd);
}
</script>
</body>
</html>
)rawliteral";

#endif  // HTML_PAGE_H
