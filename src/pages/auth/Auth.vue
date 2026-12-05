<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { authService } from '@/services/authService'
import { signIn } from '@/stores/authStore'
import { required, emailRule } from '@/utils/validators'
import { googleClientId, renderGoogleButton } from '@/utils/googleSignIn'

const route = useRoute()
const router = useRouter()

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '')

const authCoverUrl = supabaseUrl
  ? `${supabaseUrl}/storage/v1/object/public/eventos-portadas/Portadaeventos.jpg`
  : ''

const authCoverStyle = authCoverUrl
  ? { '--auth-cover-image': `url("${authCoverUrl}")` }
  : undefined

const register = computed(() => route.path === '/registro')
const firstName = ref('')
const lastName = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const showPassword = ref(false)
const showConfirmPassword = ref(false)
const busy = ref(false)
const error = ref('')
const message = ref('')
const googleButton = ref(null)

// US-001: el botón de registro solo se habilita cuando los campos obligatorios son válidos.
const registerValid = computed(
  () =>
    required(firstName.value) === true &&
    required(lastName.value) === true &&
    required(email.value) === true &&
    emailRule(email.value) === true &&
    password.value.length >= 8 &&
    confirmPassword.value === password.value
)

const nextQuery = computed(() =>
  typeof route.query.next === 'string' ? { next: route.query.next } : {}
)

// Vuelve a la página que pidió iniciar sesión (por ejemplo, la compra). Solo rutas internas.
async function goAfterLogin() {
  const next = route.query.next
  const internal = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//')
  await router.push(internal ? next : '/')
}

async function loginWithGoogle(idToken) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    signIn(await authService.googleLogin(idToken))
    await goAfterLogin()
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  renderGoogleButton(googleButton.value, loginWithGoogle).catch((failure) => {
    error.value = failure.message
  })

  // Si se acaba de registrar, precarga el correo y muestra el mensaje
  const state = window.history.state
  if (state?.registered) {
    email.value = state.email || ''
    message.value = 'Tu cuenta está lista. Inicia sesión para comenzar.'
  }
})

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const credentials = { email: email.value.trim(), password: password.value }
    if (register.value) {
      await authService.register({
        ...credentials,
        firstName: firstName.value.trim(),
        lastName: lastName.value.trim(),
        confirmPassword: confirmPassword.value
      })
      password.value = ''
      confirmPassword.value = ''
      message.value = 'Tu cuenta está lista. Inicia sesión para comenzar.'
      await router.push({
        path: '/login',
        query: nextQuery.value,
        state: { email: credentials.email, registered: true }
      })
    } else {
      signIn(await authService.login(credentials))
      await goAfterLogin()
    }
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <q-page class="auth-page">
    <aside
      class="auth-aside"
      :class="{ 'auth-aside--cover': authCoverUrl }"
      :style="authCoverStyle"
    >
      <div class="auth-badge"><q-icon name="auto_awesome" /> Eventos en Perú</div>
      <h1>Tu próximo plan <em>empieza aquí.</em></h1>
      <p>Encuentra conciertos, talleres y experiencias cerca de ti.</p>
      <div class="auth-ticket" aria-hidden="true">
        <q-icon name="confirmation_number" size="48px" />
        <div><small>EVENTOS PERÚ IA</small><strong>Explora tu ciudad</strong></div>
        <q-icon name="arrow_outward" />
      </div>
    </aside>

    <section class="auth-content">
      <div class="eyebrow">TU CUENTA</div>
      <h2>{{ register ? 'Crea tu cuenta' : 'Bienvenido de vuelta' }}</h2>
      <p>
        {{
          register
            ? 'Completa tus datos y encuentra tu próximo evento.'
            : 'Ingresa con tu correo y contraseña.'
        }}
      </p>
      <q-banner v-if="error" class="error" role="alert">{{ error }}</q-banner>
      <q-banner v-if="message" class="success" role="status">
        {{ message }}
        <router-link :to="{ path: '/login', query: nextQuery }">Iniciar sesión</router-link>
      </q-banner>

      <q-form v-else class="form-stack" @submit="submit">
        <div v-if="register" class="auth-names">
          <q-input
            v-model="firstName"
            outlined
            label="Nombres"
            maxlength="100"
            autocomplete="given-name"
            :rules="[required]"
            lazy-rules
          />
          <q-input
            v-model="lastName"
            outlined
            label="Apellidos"
            maxlength="100"
            autocomplete="family-name"
            :rules="[required]"
            lazy-rules
          />
        </div>
        <q-input
          v-model="email"
          outlined
          type="email"
          label="Correo electrónico"
          autocomplete="email"
          maxlength="254"
          :rules="[required, emailRule]"
          lazy-rules
        />
        <q-input
          v-model="password"
          outlined
          :type="showPassword ? 'text' : 'password'"
          label="Contraseña"
          :autocomplete="register ? 'new-password' : 'current-password'"
          maxlength="128"
          :rules="[required, (value) => !register || value.length >= 8 || 'Usa al menos 8 caracteres.']"
          lazy-rules
        >
          <template #append>
            <q-btn
              flat
              round
              dense
              :icon="showPassword ? 'visibility_off' : 'visibility'"
              :aria-label="showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'"
              @click="showPassword = !showPassword"
            />
          </template>
        </q-input>
        <q-input
          v-if="register"
          v-model="confirmPassword"
          outlined
          :type="showConfirmPassword ? 'text' : 'password'"
          label="Confirmar contraseña"
          autocomplete="new-password"
          maxlength="128"
          :rules="[required, (value) => value === password || 'Las contraseñas deben coincidir.']"
          lazy-rules
        >
          <template #append>
            <q-btn
              flat
              round
              dense
              :icon="showConfirmPassword ? 'visibility_off' : 'visibility'"
              :aria-label="showConfirmPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'"
              @click="showConfirmPassword = !showConfirmPassword"
            />
          </template>
        </q-input>
        <q-btn
          type="submit"
          unelevated
          color="primary"
          no-caps
          :label="register ? 'Crear cuenta' : 'Iniciar sesión'"
          :loading="busy"
          :disable="register && !registerValid"
        />
        <!-- US-018 -->
        <p v-if="!register" class="auth-switch">
          <router-link to="/recuperar-contrasena">Olvidé mi contraseña</router-link>
        </p>
      </q-form>

      <div v-if="googleClientId && !message" class="auth-google">
        <div class="auth-divider"><span>o</span></div>
        <div ref="googleButton" class="auth-google-btn"></div>
      </div>

      <p class="auth-switch">
        {{ register ? '¿Ya tienes una cuenta?' : '¿Todavía no tienes cuenta?' }}
        <router-link :to="{ path: register ? '/login' : '/registro', query: nextQuery }">{{
          register ? 'Inicia sesión' : 'Regístrate'
        }}</router-link>
      </p>
    </section>
  </q-page>
</template>

<style scoped>
.auth-google { margin-top: 16px; }
.auth-divider { display: flex; align-items: center; gap: 12px; color: var(--text-secondary); font-size: 13px; margin-bottom: 14px; }
.auth-divider::before, .auth-divider::after { content: ''; flex: 1; height: 1px; background: var(--border-color); }
.auth-google-btn { display: flex; justify-content: center; min-height: 44px; }

.auth-aside.auth-aside--cover {
  background-color: #0a1430;
  background-image:
    linear-gradient(
      90deg,
      rgb(5 12 33 / 88%) 0%,
      rgb(5 12 33 / 68%) 45%,
      rgb(5 12 33 / 25%) 100%
    ),
    var(--auth-cover-image);
  background-size: cover;
  background-position: center, 62% center;
  background-repeat: no-repeat;
}
</style>
