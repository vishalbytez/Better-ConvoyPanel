<?php

namespace Convoy\Http\Controllers\Admin;

use Convoy\Http\Controllers\ApiController;
use Convoy\Mail\TemplateMail;
use Convoy\Models\EmailLog;
use Convoy\Models\NotificationTemplate;
use Convoy\Services\Notifications\NotificationMailer;
use Convoy\Services\Notifications\TemplateRegistry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

class NotificationTemplateController extends ApiController
{
    public function __construct(private NotificationMailer $mailer)
    {
    }

    public function index(): JsonResponse
    {
        $data = [];
        foreach (TemplateRegistry::all() as $key => $def) {
            $current = $this->mailer->template($key);
            $data[] = [
                'key' => $key,
                'name' => $def['name'],
                'description' => $def['description'],
                'subject' => $current['subject'],
                'enabled' => $current['enabled'],
                'customized' => $current['customized'],
                'sent_count' => EmailLog::where('template_key', $key)->where('status', 'sent')->count(),
            ];
        }

        return new JsonResponse(['data' => $data]);
    }

    public function show(string $key): JsonResponse
    {
        return new JsonResponse(['data' => $this->payload($key)]);
    }

    public function update(Request $request, string $key): JsonResponse
    {
        $this->definition($key);

        $validated = $request->validate([
            'subject' => ['required', 'string', 'max:500'],
            'body' => ['required', 'string', 'max:65000'],
            'enabled' => ['required', 'boolean'],
        ]);

        NotificationTemplate::updateOrCreate(['key' => $key], $validated);

        return new JsonResponse(['data' => $this->payload($key)]);
    }

    public function reset(string $key): JsonResponse
    {
        $this->definition($key);

        $enabled = NotificationTemplate::where('key', $key)->value('enabled');
        NotificationTemplate::where('key', $key)->delete();
        if ($enabled === false || $enabled === 0) {
            // keep the on/off choice, only reset the content
            $def = TemplateRegistry::get($key);
            NotificationTemplate::create(['key' => $key, 'subject' => $def['subject'], 'body' => $def['body'], 'enabled' => false]);
        }

        return new JsonResponse(['data' => $this->payload($key)]);
    }

    public function preview(Request $request, string $key): JsonResponse
    {
        $this->definition($key);

        $validated = $request->validate([
            'subject' => ['required', 'string', 'max:500'],
            'body' => ['required', 'string', 'max:65000'],
        ]);

        $vars = TemplateRegistry::sampleData();

        try {
            $html = $this->mailer->renderHtml($this->mailer->renderMarkdown($validated['body'], $vars));
        } catch (Throwable $e) {
            return new JsonResponse(['errors' => [['detail' => 'Template could not be rendered: ' . $e->getMessage()]]], 422);
        }

        return new JsonResponse([
            'data' => [
                'subject' => $this->mailer->renderText($validated['subject'], $vars),
                'html' => $html,
            ],
        ]);
    }

    public function test(Request $request, string $key): JsonResponse
    {
        $this->definition($key);

        $validated = $request->validate([
            'to' => ['required', 'email', 'max:255'],
            'subject' => ['required', 'string', 'max:500'],
            'body' => ['required', 'string', 'max:65000'],
        ]);

        $vars = TemplateRegistry::sampleData();

        try {
            Mail::to($validated['to'])->send(new TemplateMail(
                '[Test] ' . $this->mailer->renderText($validated['subject'], $vars),
                $this->mailer->renderMarkdown($validated['body'], $vars),
            ));
        } catch (Throwable $e) {
            return new JsonResponse(['errors' => [['code' => 'MAIL_FAILED', 'status' => '422', 'detail' => $e->getMessage()]]], 422);
        }

        return new JsonResponse(['data' => ['sent' => true, 'to' => $validated['to']]]);
    }

    private function definition(string $key): array
    {
        $def = TemplateRegistry::get($key);
        if (!$def) {
            throw new NotFoundHttpException('Unknown template.');
        }

        return $def;
    }

    private function payload(string $key): array
    {
        $def = $this->definition($key);
        $current = $this->mailer->template($key);
        $vars = [];
        foreach (TemplateRegistry::variablesFor($key) as $name => $label) {
            $vars[] = ['name' => $name, 'label' => $label];
        }

        return [
            'key' => $key,
            'name' => $def['name'],
            'description' => $def['description'],
            'subject' => $current['subject'],
            'body' => $current['body'],
            'enabled' => $current['enabled'],
            'customized' => $current['customized'],
            'default_subject' => $def['subject'],
            'default_body' => $def['body'],
            'variables' => $vars,
        ];
    }
}
