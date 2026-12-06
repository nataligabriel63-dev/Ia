# Pasta APK — CineForge Studio (Android)

Esta pasta contém toda a configuração necessária para empacotar e compilar o **CineForge Studio** como aplicativo Android (`.apk`), além da instalação direta via PWA já habilitada no aplicativo.

## Opção 1: Instalação Direta no Celular (Sem Play Store, Sem PC)
O CineForge Studio já está configurado como aplicativo instalável (PWA Standalone):
1. Abra a URL do aplicativo no **Google Chrome** do Android.
2. Toque no botão **Instalar App** no cabeçalho superior (ou menu `⋮` → **Adicionar à tela inicial / Instalar aplicativo**).
3. O aplicativo é instalado diretamente na tela inicial em modo tela cheia, com ícone próprio e sem barra de navegador.

## Opção 2: Gerar o Arquivo `.apk` Binário (Local com Android Studio / JDK 17)
Este servidor web não possui o Android SDK/Java instalado para compilar o binário `.apk` diretamente aqui, mas todos os manifestos estão prontos nesta pasta:

1. Baixe esta pasta usando o botão **Baixar Pasta APK (.zip)** dentro do aplicativo.
2. Em um computador com **Node.js 18+**, **Java JDK 17+** e **Android SDK**:
   ```bash
   chmod +x APK/build-apk.sh
   ./APK/build-apk.sh
   ```
3. O script gera automaticamente o arquivo `.apk` instalável via Capacitor (`assembleDebug` / `assembleRelease`) ou Bubblewrap TWA (`APK/android-twa/twa-manifest.json`).

## Opção 3: Compilar o `.apk` na Nuvem via GitHub Actions (Grátis)
Copie `APK/github-build-apk.yml` para `.github/workflows/build-apk.yml` no seu repositório GitHub. Ao executar o workflow, o GitHub gera e disponibiliza `CineForge-Studio-APK` (`app-debug.apk`) para download direto.
