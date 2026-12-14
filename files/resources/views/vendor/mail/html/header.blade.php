@props(['url'])
<tr>
<td class="header">
<a href="{{ $url }}" style="display: inline-block; text-decoration: none;">
<img src="{{ rtrim(config('app.url'), '/') }}{{ \Convoy\Services\Settings\BrandingService::get()['logo_url'] }}" width="56" height="56" alt="{{ config('app.name') }}" style="display: block; margin: 0 auto 8px; width: 56px; height: 56px; border: 0;">
<span style="display: block; color: #3d4852; font-size: 19px; font-weight: bold;">{!! $slot !!}</span>
</a>
</td>
</tr>
