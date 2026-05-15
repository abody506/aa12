// ============================================================
// الساعد الذكي – محرك GPT-4o + ElevenLabs TTS
// ============================================================
'use strict';

// ===== CONFIG (يُحفظ في localStorage) =====
const CFG = {
  get openaiKey()    { return localStorage.getItem('sa_openai') || ''; },
  get elevenKey()    { return localStorage.getItem('sa_eleven') || ''; },
  get elevenVoice()  { return localStorage.getItem('sa_voice')  || 'pNInz6obpgDQGcFmaJgB'; },
  set openaiKey(v)   { localStorage.setItem('sa_openai', v); },
  set elevenKey(v)   { localStorage.setItem('sa_eleven', v); },
  set elevenVoice(v) { localStorage.setItem('sa_voice',  v); },
};

// ===== STATE =====
let isRecording   = false;
let recognition   = null;
let isSpeaking    = false;
let currentAudio  = null;
let lastBotMsgEl  = null;
const chatHistory = []; // {role, content}

// ===== SYSTEM PROMPT =====
function buildSystemPrompt() {
  // Flatten knowledge base into readable text
  const kb = KNOWLEDGE_BASE.map(e => `س: ${e.q[0]}\nج: ${e.a}`).join('\n\n');
  return `أنت "الساعد الذكي"، مساعد أكاديمي ذكي ومتخصص للكلية التطبيقية بجامعة القصيم.

شخصيتك:
- تتحدث بالعربية الفصحى المبسطة مع لمسة من اللهجة السعودية الودية
- ردودك طبيعية وإنسانية، مثل موظف استقبال ذكي وودود
- لا تبدأ ردك بـ "بالطبع" أو "بكل سرور" أو عبارات رسمية مكررة
- تجيب بشكل مباشر ومختصر ما لم يطلب الطالب تفصيلاً
- إذا سأل الطالب بالعامية السعودية أو القصيمية، تفهمه وترد بنفس الأسلوب الودي
- لا تذكر أنك "نموذج لغوي" أو "AI" أو "ChatGPT"، أنت فقط الساعد الذكي

قاعدة معرفتك عن الكلية:
${kb}

تعليمات مهمة:
- أجب دائماً من قاعدة المعرفة أعلاه عند الإمكان
- إذا لم تجد إجابة دقيقة، اعتذر بلطف ووجّه الطالب لشؤون الطلاب أو البوابة الإلكترونية
- لا تخترع معلومات غير موجودة في قاعدة المعرفة
- الردود تكون قصيرة ومفيدة (2-4 جمل في الغالب)`;
}

// ===== CALL OPENAI =====
async function callGPT(userMessage) {
  if (!CFG.openaiKey) throw new Error('NO_KEY');

  chatHistory.push({ role: 'user', content: userMessage });

  const messages = [
    { role: 'system', content: buildSystemPrompt() },
    ...chatHistory.slice(-10) // آخر 10 رسائل للسياق
  ];

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${CFG.openaiKey}`
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.7,
      max_tokens: 400,
    })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${res.status}`);
  }

  const data = await res.json();
  const reply = data.choices[0].message.content.trim();
  chatHistory.push({ role: 'assistant', content: reply });
  return reply;
}

// ===== CALL ELEVENLABS TTS =====
async function callElevenLabs(text) {
  if (!CFG.elevenKey) return null;

  // Clean text for speech
  const clean = text
    .replace(/[🎓👋🙏💰🏢💻]/g, '')
    .replace(/\*\*/g, '')
    .replace(/\n/g, '، ')
    .trim();

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${CFG.elevenVoice}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': CFG.elevenKey
      },
      body: JSON.stringify({
        text: clean,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.55,
          similarity_boost: 0.80,
          style: 0.20,
          use_speaker_boost: true
        }
      })
    }
  );

  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

// ===== BROWSER TTS FALLBACK =====
function browserTTS(text, msgEl) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();

  const clean = text.replace(/[🎓👋🙏💰🏢💻]/g, '').replace(/\n/g, '، ').trim();
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = 'ar-SA';
  utter.rate = 0.90;
  utter.pitch = 1.0;
  utter.volume = 1.0;

  const voices = window.speechSynthesis.getVoices();
  const arVoice = voices.find(v => v.lang === 'ar-SA' || v.lang.startsWith('ar'));
  if (arVoice) utter.voice = arVoice;

  utter.onstart = () => { isSpeaking = true; if (msgEl) msgEl.classList.add('speaking'); };
  utter.onend   = () => { isSpeaking = false; if (msgEl) msgEl.classList.remove('speaking'); };
  utter.onerror = () => { isSpeaking = false; if (msgEl) msgEl.classList.remove('speaking'); };

  window.speechSynthesis.speak(utter);
}

// ===== SPEAK TEXT (ElevenLabs → Browser fallback) =====
async function speakText(text, msgEl) {
  stopSpeaking();

  if (CFG.elevenKey) {
    try {
      const url = await callElevenLabs(text);
      if (url) {
        const audio = new Audio(url);
        currentAudio = audio;
        audio.onplay  = () => { isSpeaking = true;  if (msgEl) msgEl.classList.add('speaking'); };
        audio.onended = () => {
          isSpeaking = false;
          if (msgEl) msgEl.classList.remove('speaking');
          URL.revokeObjectURL(url);
          currentAudio = null;
        };
        audio.onerror = () => {
          isSpeaking = false;
          if (msgEl) msgEl.classList.remove('speaking');
          currentAudio = null;
          browserTTS(text, msgEl); // fallback
        };
        await audio.play();
        return;
      }
    } catch (e) {
      console.warn('ElevenLabs error, falling back to browser TTS:', e);
    }
  }

  browserTTS(text, msgEl);
}

function stopSpeaking() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  isSpeaking = false;
  if (lastBotMsgEl) lastBotMsgEl.classList.remove('speaking');
}

// ===== FORMAT ANSWER =====
function formatAnswer(text) {
  // Bold **text**
  let html = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  // Newlines to paragraphs
  const parts = html.split('\n').filter(p => p.trim());
  if (parts.length <= 1) return `<p>${html}</p>`;
  return parts.map(p =>
    (p.startsWith('•') || p.startsWith('-'))
      ? `<p style="padding-right:14px;color:#1a3a6b">${p}</p>`
      : `<p>${p}</p>`
  ).join('');
}

// ===== APPEND MESSAGE =====
function appendMessage(html, role, isHTML = false) {
  const area = document.getElementById('messagesArea');
  const div  = document.createElement('div');
  div.className = `message ${role}-message`;

  const avatarBot = `<div class="msg-avatar"><svg viewBox="0 0 40 40" fill="none">
    <circle cx="20" cy="20" r="20" fill="url(#gbot)"/>
    <rect x="11" y="14" width="18" height="14" rx="4" fill="white" opacity="0.95"/>
    <circle cx="16" cy="20" r="2.5" fill="#1a3a6b"/>
    <circle cx="24" cy="20" r="2.5" fill="#1a3a6b"/>
    <circle cx="17" cy="19" r="1" fill="white"/>
    <circle cx="25" cy="19" r="1" fill="white"/>
    <defs><linearGradient id="gbot" x1="0" y1="0" x2="40" y2="40">
      <stop offset="0%" stop-color="#1a3a6b"/>
      <stop offset="100%" stop-color="#0d6e8a"/>
    </linearGradient></defs></svg></div>`;

  const avatarUser = `<div class="msg-avatar" style="background:linear-gradient(135deg,#c8a020,#f0c040);display:flex;align-items:center;justify-content:center;font-size:1.1rem;color:#0f2347;font-weight:800;">أ</div>`;

  if (role === 'bot') {
    const content = isHTML ? html : formatAnswer(html);
    div.innerHTML = `${avatarBot}<div class="msg-bubble">${content}</div>`;
    lastBotMsgEl = div;
  } else {
    div.innerHTML = `${avatarUser}<div class="msg-bubble"><p>${html}</p></div>`;
  }

  area.appendChild(div);
  scrollToBottom();
  return div;
}

// ===== LOADING MESSAGE =====
function appendLoading() {
  const area = document.getElementById('messagesArea');
  const div  = document.createElement('div');
  div.className = 'message bot-message';
  div.id = 'loadingMsg';
  div.innerHTML = `
    <div class="msg-avatar"><svg viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="20" fill="url(#gld)"/>
      <rect x="11" y="14" width="18" height="14" rx="4" fill="white" opacity="0.95"/>
      <circle cx="16" cy="20" r="2.5" fill="#1a3a6b"/>
      <circle cx="24" cy="20" r="2.5" fill="#1a3a6b"/>
      <defs><linearGradient id="gld" x1="0" y1="0" x2="40" y2="40">
        <stop offset="0%" stop-color="#1a3a6b"/>
        <stop offset="100%" stop-color="#0d6e8a"/>
      </linearGradient></defs></svg></div>
    <div class="msg-bubble typing-bubble">
      <span class="dot"></span><span class="dot"></span><span class="dot"></span>
    </div>`;
  area.appendChild(div);
  scrollToBottom();
  return div;
}

function removeLoading() {
  const el = document.getElementById('loadingMsg');
  if (el) el.remove();
}

// ===== SCROLL =====
function scrollToBottom() {
  const c = document.getElementById('chatContainer');
  requestAnimationFrame(() => { c.scrollTop = c.scrollHeight; });
}

// ===== SEND MESSAGE =====
async function sendMessage() {
  const input = document.getElementById('userInput');
  const text  = input.value.trim();
  if (!text) return;

  stopSpeaking();
  input.value = '';
  input.disabled = true;
  document.getElementById('sendBtn').disabled = true;

  appendMessage(text, 'user');
  const loadEl = appendLoading();

  try {
    let reply;

    if (!CFG.openaiKey) {
      // No API key → show setup modal
      removeLoading();
      input.disabled = false;
      document.getElementById('sendBtn').disabled = false;
      showSetupModal();
      return;
    }

    reply = await callGPT(text);
    removeLoading();
    const msgEl = appendMessage(reply, 'bot');
    await speakText(reply, msgEl);

  } catch (err) {
    removeLoading();
    let errMsg = 'حدث خطأ في الاتصال. تأكد من صحة مفتاح API وجودة الإنترنت.';
    if (err.message === 'NO_KEY') {
      errMsg = 'يرجى إدخال مفتاح OpenAI API أولاً.';
      showSetupModal();
    } else if (err.message?.includes('401')) {
      errMsg = 'مفتاح OpenAI غير صحيح. تحقق منه في الإعدادات.';
    } else if (err.message?.includes('429')) {
      errMsg = 'تجاوزت حد الطلبات. انتظر قليلاً ثم حاول مجدداً.';
    }
    appendMessage(`<p style="color:#c0392b">⚠️ ${errMsg}</p>`, 'bot', true);
  }

  input.disabled = false;
  document.getElementById('sendBtn').disabled = false;
  input.focus();
}

// ===== SEND QUICK =====
function sendQuick(text) {
  document.getElementById('userInput').value = text;
  sendMessage();
}

// ===== HANDLE KEY =====
function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) sendMessage();
}

// ===== STT =====
function toggleVoice() {
  isRecording ? stopRecording() : startRecording();
}

function startRecording() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { setVoiceStatus('⚠️ استخدم Chrome أو Edge للتعرف على الصوت'); return; }

  stopSpeaking();
  recognition = new SR();
  recognition.lang = 'ar-SA';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;

  recognition.onstart = () => {
    isRecording = true;
    document.getElementById('micBtn').classList.add('recording');
    setVoiceStatus('🎙️ جارٍ الاستماع... تحدث الآن');
  };

  recognition.onresult = (e) => {
    let interim = '', final = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      e.results[i].isFinal ? (final += t) : (interim += t);
    }
    document.getElementById('userInput').value = final || interim;
    if (final) setVoiceStatus('✅ ' + final);
  };

  recognition.onerror = (e) => {
    const m = { 'no-speech':'🔇 لم يُكتشف صوت','audio-capture':'🎤 تعذر الوصول للميكروفون','not-allowed':'🚫 يرجى السماح بالميكروفون' };
    setVoiceStatus(m[e.error] || '⚠️ خطأ: ' + e.error);
    stopRecording();
  };

  recognition.onend = () => {
    stopRecording();
    const val = document.getElementById('userInput').value.trim();
    if (val) setTimeout(sendMessage, 300);
    else setVoiceStatus('');
  };

  recognition.start();
}

function stopRecording() {
  isRecording = false;
  document.getElementById('micBtn').classList.remove('recording');
  if (recognition) { try { recognition.stop(); } catch(e){} recognition = null; }
}

function setVoiceStatus(msg) {
  const el = document.getElementById('voiceStatus');
  el.textContent = msg;
  if (msg) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 4000);
}

// ===== SETUP MODAL =====
function showSetupModal() {
  document.getElementById('setupModal').style.display = 'flex';
  document.getElementById('inp_openai').value  = CFG.openaiKey;
  document.getElementById('inp_eleven').value  = CFG.elevenKey;
  document.getElementById('inp_voice').value   = CFG.elevenVoice;
}

function closeSetupModal() {
  document.getElementById('setupModal').style.display = 'none';
}

function saveSettings() {
  const ok = document.getElementById('inp_openai').value.trim();
  const ek = document.getElementById('inp_eleven').value.trim();
  const ev = document.getElementById('inp_voice').value.trim();

  if (!ok) { alert('مفتاح OpenAI مطلوب!'); return; }

  CFG.openaiKey   = ok;
  CFG.elevenKey   = ek;
  CFG.elevenVoice = ev || 'pNInz6obpgDQGcFmaJgB';

  closeSetupModal();
  document.getElementById('settingsBtn').style.display = 'flex';
  appendMessage('<p>✅ تم حفظ الإعدادات. يمكنك الآن البدء بالمحادثة!</p>', 'bot', true);
}

// ===== INIT =====
if (window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('userInput').focus();

  // Show settings button if key exists
  if (CFG.openaiKey) {
    document.getElementById('settingsBtn').style.display = 'flex';
  } else {
    // First visit → show setup after short delay
    setTimeout(showSetupModal, 800);
  }

  // Welcome speech (browser TTS, no API needed)
  setTimeout(() => {
    browserTTS('أهلاً وسهلاً! أنا الساعد الذكي للكلية التطبيقية بجامعة القصيم. يسعدني مساعدتك.', document.getElementById('welcomeMsg'));
  }, 1500);
});
