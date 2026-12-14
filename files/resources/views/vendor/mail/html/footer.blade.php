<tr>
<td>
<table class="footer" align="center" width="570" cellpadding="0" cellspacing="0" role="presentation">
<tr>
<td class="content-cell" align="center">
<img src="{{ rtrim(config('app.url'), '/') }}{{ \Convoy\Services\Settings\BrandingService::get()['logo_url'] }}" width="28" height="28" alt="{{ config('app.name') }}" style="display: block; margin: 0 auto 6px; width: 28px; height: 28px; border: 0; opacity: 0.85;">
{{ Illuminate\Mail\Markdown::parse($slot) }}
</td>
</tr>
</table>
</td>
</tr>
