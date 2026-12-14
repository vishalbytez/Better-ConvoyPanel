<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
<head>
    @php($brand = \Convoy\Services\Settings\BrandingService::get())
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">

    <title>{{ $brand['name'] }}</title>

    <link rel="icon" href="{{ $brand['logo_url'] }}">
    <link rel="apple-touch-icon" href="{{ $brand['logo_url'] }}">

    <meta name="title" content="{{ $brand['name'] }}">
    <meta name="application-name" content="{{ $brand['name'] }}">
    <meta name="apple-mobile-web-app-title" content="{{ $brand['name'] }}">
    <meta name="description" content="{{ $brand['name'] }} virtual machine control panel">
    <meta name="theme-color" content="#020617">
    <meta name="google" content="notranslate">

    <meta property="og:type" content="website">
    <meta property="og:url" content="{{ url('/') }}">
    <meta property="og:site_name" content="{{ $brand['name'] }}">
    <meta property="og:title" content="{{ $brand['name'] }}">
    <meta property="og:image" content="{{ url($brand['logo_url']) }}">

    <!-- Fonts -->
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">

    <!-- Inject Data -->
    <script>
        window.ConvoyRecaptcha = {!! json_encode(\Convoy\Services\Settings\RecaptchaService::publicConfig(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) !!};
        window.ConvoyBranding = {!! json_encode($brand, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) !!};
    </script>
    @if(!is_null(Auth::user()))
        <script>
            window.ConvoyUser = {!! json_encode(Auth::user()->toReactObject()) !!};
            window.ConvoyImpersonator = {!! json_encode(session()->has('impersonator_id') ? ['id' => session('impersonator_id'), 'name' => session('impersonator_name')] : null) !!};
        </script>
    @endif

    @if(!empty($siteConfiguration))
        <script>
            window.SiteConfiguration = {!! json_encode($siteConfiguration) !!};
        </script>
    @endif

    <!-- Scripts -->
    @viteReactRefresh
    @vite('resources/scripts/main.tsx')
</head>
<body class="font-sans antialiased">
<div id="root"></div>
</body>
</html>
