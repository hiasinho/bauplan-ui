# frozen_string_literal: true

module BauplanUI
  register :form, kind: :group,
    required: {url: :href, method: INTERACTION.fetch(:method), children: BODY}, optional: BASE.merge(multipart: :bool) do |n|
    BauplanUI.fail_at("form.url", "expected a site-local path starting with /") unless n[:url].start_with?("/")
    BauplanUI.fail_at("form", "forms cannot be nested") if @in_native_form

    # Capture once in this view so even custom file controls participate and
    # generated IDs share the surrounding tree's sequence and reservations.
    begin
      @in_native_form = true
      body = capture { nodes(n[:children]) }
    ensure
      @in_native_form = false
    end
    # The file input may appear before or after its form. A file rendered
    # separately (another partial or Turbo Frame) needs an explicit opt-in.
    multipart = n[:multipart] || @upload_forms&.key?(n[:id]) || body.include?(' type="file"')
    if rails_view
      # A per-action token is invalid at an alternate destination. Use Rails'
      # multi-action token only for forms with a declared local alternate submitter.
      options = {}
      if n[:method] != "get" && @alternate_forms&.key?(n[:id] || n.object_id) && rails_view.protect_against_forgery?
        options[:authenticity_token] = rails_view.form_authenticity_token(form_options: {})
      end
      html = rails_view.form_with(url: n[:url], method: n[:method], local: true, multipart: multipart, **options,
        html: n.slice(:id, :data, :aria).merge(class: "bpu-stack")) { body.html_safe }
      raw safe(html)
    else
      method = n[:method]
      form(**attrs(n), class: "bpu-stack", action: n[:url], method: method == "get" ? "get" : "post",
           enctype: multipart ? "multipart/form-data" : nil) do
        unless %w[get post].include?(method)
          input(type: "hidden", name: "_method", value: method, autocomplete: "off")
        end
        raw safe(body)
      end
    end
  end
end
