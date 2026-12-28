module WorksheetsHelper
  # The version a form is based on. The editor's script updates every copy after
  # each background save.
  def edition_field(edition) = {ui: :hidden_field, name: "edition", value: edition.to_s, data: {"folio-edition" => "true"}}

  # The typed text was refused because the worksheet moved on. It is on screen only.
  def unsaved_alert(worksheet)
    return unless @unsaved

    if @unsaved == :closed
      where = worksheet.estimate ? {label: "Open #{worksheet.heading}", href: estimate_path(worksheet.estimate)} : {label: "Open estimates", href: estimates_path}
      {ui: :alert, id: "refused", tone: :danger, title: "Not saved: this worksheet is finished",
       description: "It was saved, sent or discarded in another tab. What you typed is still below, but it cannot be added there. Copy what you need before you leave.",
       actions: [{ui: :button, size: :sm, target: "_blank", trailing: "external-link", **where}]}
    else
      {ui: :alert, id: "refused", tone: :danger, title: "Not saved: this worksheet changed in another tab",
       description: "What you typed is still below. Compare it with the other version, then choose which one to keep.",
       actions: [{ui: :button, size: :sm, label: "Open the other version", href: edit_worksheet_path(worksheet), target: "_blank", trailing: "external-link"},
                 {ui: :button, size: :sm, type: :submit, form: "worksheet_form", name: "step", value: "replace-#{worksheet.edition}",
                  label: "Replace it with what I typed", formnovalidate: true}]}
    end
  end

  # Send or discard was pressed on a page showing an older version.
  def moved_alert
    return [] unless @moved

    [{ui: :alert, id: "refused", tone: :danger, title: action_name == "destroy" ? "Nothing was discarded" : "Nothing was saved or sent",
      description: "This worksheet changed in another tab after you opened that page. This is the latest version. Check it, then try again."}]
  end

  def live_totals(estimate)
    {"estimate_subtotal" => money(estimate.subtotal_cents), "estimate_tax" => money(estimate.tax_cents),
     "estimate_total" => money(estimate.total_cents)}
      .merge(estimate.lines.each_with_index.to_h { |line, i| ["line_#{i}_amount", line_amount(line)] })
  end

  def line_amount(line) = !line.untouched? && line.valid? ? money(line.cents) : "–"

  def editor_tree(estimate, worksheet)
    {ui: :stack, gap: :lg, children: [
      edition_field(@unsaved ? params[:edition] : worksheet.edition),
      unsaved_alert(worksheet),
      editor_errors(estimate),
      {ui: :press_sheet, label: worksheet.heading, children: [
        {ui: :split, children: [
          text(@unsaved ? "Not kept. What you typed is only on this page." : "Changes are kept in your worksheet as you type.", :muted, id: "save_state", aria: {live: "polite"}),
          # First submit button in the form, so Enter in a field lands here and
          # never removes a line. The script hides it once totals are live.
          {ui: :cluster, id: "manual_totals", children: [
            {ui: :button, type: :submit, name: "step", value: "totals", label: "Update totals", size: :sm, formnovalidate: true}
          ]}
        ]},
        {ui: :grid, columns: "2", min_cell: :wide, align: :start, children: [
          {ui: :native_select, attribute: :client_id, label: "Client", placeholder: "Choose a client", required: true,
           options: Client.order(:name).map { {value: _1.id.to_s, label: _1.name} }, error: estimate.errors[:client].any? ? "Choose a client" : nil}.compact,
          {ui: :input, attribute: :title, label: "Job title", placeholder: "Autumn programme, 48 pages", maxlength: 140, required: true},
          {ui: :input, attribute: :valid_until, type: :date, label: "Valid until"},
          {ui: :input_group, attribute: :tax_rate, label: "Tax rate", suffix: "%", inputmode: :decimal, required: true}
        ]},
        {ui: :stack, gap: :md, children: [
          *([line_table(estimate)] if estimate.lines.any?),
          {ui: :cluster, children: [
            {ui: :button, type: :submit, name: "step", value: "add", label: "Add item", icon: "plus", formnovalidate: true,
             disabled: estimate.lines.size >= Estimate::MAX_LINES}
          ]}
        ]},
        {ui: :textarea, attribute: :notes, label: "Notes for the client", rows: 3, maxlength: 2000,
         placeholder: "Stock, finishing, delivery or payment terms"},
        totals(estimate, ids: {subtotal: "estimate_subtotal", tax: "estimate_tax", total: "estimate_total"})
      ]},
      ({ui: :action_bar, label: "Worksheet actions", actions: [
        {ui: :button, type: :submit, name: "step", value: "review", label: "Review estimate", variant: :primary, trailing: "arrow-right", formnovalidate: true},
        {ui: :button, type: :submit, name: "step", value: "save", label: "Save draft", formnovalidate: true}
      ], secondary: [
        {ui: :button, type: :submit, form: "discard_worksheet", label: "Discard changes", variant: :ghost}
      ]} unless @unsaved == :closed)
    ].compact}
  end

  def line_table(estimate)
    {ui: :line_ledger, id: "estimate_lines", label: "Items", lines: estimate.lines.each_with_index.map { |line, i|
      {description: line_field(line, i, :description, "Item", ui: :textarea, rows: 2, resize: :auto, maxlength: 500),
       quantity: line_field(line, i, :quantity, "Quantity", ui: :input, inputmode: :decimal),
       unit_price: line_field(line, i, :unit_price, "Unit price", ui: :input_group, prefix: "$", inputmode: :decimal),
       amount: text(line_amount(line), id: "line_#{i}_amount"),
       remove: {ui: :button, type: :submit, name: "step", value: "remove-#{i}", label: "Remove item #{i + 1}", icon: "trash",
                icon_only: true, variant: :ghost, formnovalidate: true}}
    }}
  end

  def line_field(line, index, attribute, label, **control)
    {label: "#{label} #{index + 1}", hidden_label: true, id: line_field_id(index, attribute),
     name: "estimate[lines_attributes][#{index}][#{attribute}]", value: line.public_send(:"#{attribute}_before_type_cast").to_s,
     error: (line.errors[attribute].first&.upcase_first if @preview.errors.any?),
     autofocus: (true if flash[:focus_line] == index && attribute == :description), **control}.compact
  end

  def line_field_id(index, attribute) = "estimate_lines_attributes_#{index}_#{attribute}"

  def editor_errors(estimate)
    return if estimate.errors.empty?

    fields = {client: ["Client", "estimate_client_id"], title: ["Job title", "estimate_title"], notes: ["Notes", "estimate_notes"],
              valid_until: ["Valid until", "estimate_valid_until"], tax_rate: ["Tax rate", "estimate_tax_rate"]}
    list = fields.flat_map do |attribute, (name, field)|
      estimate.errors[attribute].first(1).map { {message: attribute == :client ? "Choose a client" : "#{name} #{_1}", field:} }
    end
    list += estimate.lines.each_with_index.flat_map do |line, i|
      line.errors.map { {message: "Item #{i + 1}: #{_1.attribute.to_s.humanize.downcase} #{_1.message}", field: line_field_id(i, _1.attribute)} }
    end
    list += estimate.errors[:lines].grep_v(/\Ais invalid\z/).map { {message: "Items #{_1}", field: (line_field_id(0, :description) if estimate.lines.any?)}.compact }
    {ui: :error_summary, focus: true, title: "Not saved yet: #{pluralize(list.size, "thing")} to fix",
     description: "Everything you typed is still here.", errors: list}
  end

  def outdated_alert(worksheet)
    return [] unless worksheet.outdated?

    estimate = worksheet.estimate
    [{ui: :alert, id: "refused", tone: :danger, title: @refused ? "Nothing was saved" : "#{estimate.reference} has changed",
     description: "#{estimate.reference} was changed after you opened this worksheet and is now #{Estimate::STATUSES.fetch(estimate.status).downcase}. " \
                  "Compare it with your version. To start again from the current one, discard this worksheet.",
     actions: [{ui: :button, label: "Open current #{estimate.reference}", size: :sm, href: estimate_path(estimate)}]}]
  end

  def review_screen
    outdated = @worksheet.outdated?
    preview = @preview
    {ui: :page, scope: "review", width: :wide,
     header: [{ui: :page_header, title: "Review #{@worksheet.estimate ? @worksheet.heading : "new estimate"}",
               description: "Read it as the client will. Nothing has been sent."}],
     main: [
       *moved_alert, *(outdated_alert(@worksheet) unless @moved),
       estimate_sheet(preview, reference: @worksheet.heading, badge: {ui: :badge, label: "Not sent", dot: true}),
       text("A shop manager approves or declines it in Folio. The client is not contacted.", :muted),
       {ui: :action_bar, label: "Review actions", actions: [
         {ui: :button, type: :submit, form: "send_worksheet", label: "Send for approval", variant: :primary, icon: "send", disabled: outdated},
         {ui: :button, label: "Back to edit", icon: "arrow-left", href: edit_worksheet_path(@worksheet)}
       ], secondary: [
         {ui: :button, type: :submit, form: "save_worksheet", label: "Save as draft", variant: :ghost, disabled: outdated}
       ]},
       *%w[send save].map { |step|
         {ui: :form, id: "#{step}_worksheet", url: file_worksheet_path(@worksheet), method: :post,
          children: [{ui: :hidden_field, name: "step", value: step}, {ui: :hidden_field, name: "edition", value: @worksheet.edition.to_s}]}
       }
     ]}
  end
end
