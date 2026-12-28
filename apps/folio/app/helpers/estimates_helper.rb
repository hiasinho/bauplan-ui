module EstimatesHelper
  EVENTS = {
    "created" => ["Draft saved", :neutral, "file-text"], "saved" => ["Draft changed", :neutral, "pencil"],
    "sent" => ["Sent for approval", :accent, "send"], "recalled" => ["Brought back to draft", :warning, "undo"],
    "approved" => ["Approved", :positive, "check"], "declined" => ["Declined", :danger, "x"]
  }.freeze

  def estimates_screen
    header = {ui: :page_header, title: "Estimates", description: queue_summary}
    header[:actions] = [{ui: :button, type: :submit, form: "new_estimate", label: "New estimate", variant: :primary, icon: "plus"}] if current_user.clerk?
    {ui: :page, scope: "estimates", width: :wide, header: [header],
     main: [{ui: :stack, gap: :lg, children: [*unfinished_work, estimate_filters, estimate_results]},
            {ui: :form, id: "new_estimate", url: worksheets_path, method: :post, children: []}]}
  end

  def queue_summary
    waiting = Estimate.where(status: "sent")
    return "Nothing is waiting for a decision." if waiting.none?

    "#{pluralize(waiting.count, "estimate")} worth #{money(waiting.sum(:total_cents))} #{waiting.one? ? "is" : "are"} waiting for a decision."
  end

  def unfinished_work
    @unfinished.map do |sheet|
      name = sheet.payload["title"].presence || "Untitled estimate"
      {ui: :alert, tone: :neutral, icon: "pencil", title: sheet.estimate ? "Unsaved changes to #{sheet.heading}" : "Unsaved new estimate",
       description: name, actions: [{ui: :button, label: "Continue", accessible_label: "Continue #{name}",
                                     size: :sm, href: edit_worksheet_path(sheet)}]}
    end
  end

  def estimate_filters
    {ui: :form, id: "estimate_filters", url: estimates_path, method: :get, children: [
      {ui: :grid, label: "Find estimates", columns: "4", min_cell: :compact, align: :end, children: [
        {ui: :input, type: :search, name: "q", label: "Search", placeholder: "Number, title or client", icon: "search", value: @filters[:q]},
        {ui: :native_select, name: "status", label: "Status", value: @filters[:status].then { Estimate::STATUSES.key?(_1) ? _1 : "" },
         options: [{value: "", label: "Any status"}] + Estimate::STATUSES.map { |value, label| {value:, label:} }},
        {ui: :native_select, name: "client", label: "Client", value: @clients.map { _1.id.to_s }.include?(@filters[:client]) ? @filters[:client] : "",
         options: [{value: "", label: "All clients"}] + @clients.map { {value: _1.id.to_s, label: _1.name} }},
        {ui: :button, type: :submit, label: "Show", variant: :solid}
      ]}
    ]}
  end

  def estimate_results
    if @estimates.empty?
      return {ui: :empty, icon: "search", title: "No estimates match", description: "Try another client or status.",
              actions: [{ui: :button, label: "Show all estimates", href: estimates_path}]}
    end

    {ui: :table, label: "#{pluralize(@count, "estimate")}#{", showing the newest #{EstimatesController::LIMIT}" if @count > @estimates.size}",
     presentation: :adaptive,
     headers: [{label: "Estimate", priority: :primary}, {label: "Prepared by", priority: :detail}, {label: "Status"}, {label: "Total", align: :end, priority: :primary}],
     rows: @estimates.map do |estimate|
       [{ui: :stack, gap: :xs, children: [{ui: :link, label: estimate.title, href: estimate_path(estimate)},
                                          text("#{estimate.reference} · #{estimate.client.name}", :muted)]},
        text(estimate.clerk.name, :muted), status_badge(estimate), text(money(estimate.total_cents))]
     end}
  end

  # The estimate as the client would read it. Shared by the record and the review page.
  def estimate_sheet(estimate, reference: estimate.reference, badge: status_badge(estimate))
    lines = estimate.priced_lines
    {ui: :press_sheet, label: "Estimate #{reference}", children: [
      {ui: :split, align: :start, children: [
        {ui: :typography, variant: "h2", text: estimate.title}, badge
      ]},
      {ui: :description_list, layout: :grid, columns: "3", items: [
        {term: "Prepared for", value: [{strong: estimate.client.name}], detail: estimate.client.contact},
        {term: "Prepared by", value: estimate.clerk.name, detail: "Kestrel Lane Press"},
        {term: "Valid until", value: day(estimate.valid_until)}
      ]},
      ({ui: :table, label: "Items", hidden_label: true, presentation: :adaptive,
        headers: [{label: "Item", priority: :primary}, {label: "Quantity", align: :end}, {label: "Unit price", align: :end},
                  {label: "Amount", align: :end, priority: :primary}],
        rows: lines.map { |line| [{ui: :stack, children: [text(line.description)]}, text(amount(line.quantity)), text(unit_price(line.unit_price)), text(money(line.cents))] }
      } if lines.any?),
      ({ui: :alert, tone: :neutral, title: "No items yet"} if lines.empty?),
      totals(estimate),
      ({ui: :stack, gap: :xs, children: [text("Notes", :muted), *estimate.notes.split(/\R{2,}/).map { text(_1) }]} if estimate.notes.present?)
    ].compact}
  end

  def totals(estimate, ids: {})
    figure = ->(label, cents, role, id) { {ui: :stack, gap: :none, align: :end, children: [text(label, :muted), text(money(cents), role, id:).compact]} }
    {ui: :cluster, label: "Totals", gap: :xl, justify: :end, align: :end, children: [
      figure.("Subtotal", estimate.subtotal_cents, :heading, ids[:subtotal]),
      figure.("Tax", estimate.tax_cents, :heading, ids[:tax]),
      figure.("Total", estimate.total_cents, :number, ids[:total])
    ]}
  end

  def estimate_screen
    {ui: :page, scope: "estimate", width: :wide,
     header: [{ui: :page_header, title: @estimate.reference}],
     main: [*refusal(@estimate), estimate_sheet(@estimate),
            {ui: :columns, gap: :md, first: [next_step(@estimate)], second: [estimate_history(@estimate)]}]}
  end

  # Someone acted on an out-of-date page. Say what happened and what it is now.
  def refusal(estimate)
    return [] unless @refused

    last = estimate.events.last
    what = EVENTS.fetch(last.action).first.downcase
    [{ui: :alert, id: "refused", tone: :danger, title: @refused,
      description: ["This estimate changed after you opened it. Latest: ", {strong: "#{what} by #{last.user.name}"},
                    " on #{moment(last.created_at)}. The current total is #{money(estimate.total_cents)}. Check it before you continue."]}]
  end

  def next_step(estimate)
    if estimate.decidable_by?(current_user)
      decision_form(estimate)
    elsif estimate.draft? && estimate.owned_by?(current_user)
      {ui: :card, title: "Finish this draft", description: "Review it with the totals, then send it for approval.", children: [
        action_form("Edit estimate", estimate_worksheet_path(estimate), variant: :primary, icon: "pencil", full: true)
      ]}
    elsif estimate.recallable_by?(current_user)
      declined = estimate.declined?
      {ui: :card, title: declined ? "Declined" : "Waiting for a decision",
       description: declined ? "Bring it back to draft to change it and send it again." : "Need to change something? Bring it back before a manager decides.",
       children: [action_form("Bring back to draft", estimate_recall_path(estimate), fields: {revision: estimate.revision},
                              icon: "undo", full: true, variant: declined ? :primary : :outline)]}
    elsif estimate.approved?
      {ui: :alert, tone: :positive, icon: "lock", title: "Approved and locked", description: "This is the agreed price. It can no longer be edited."}
    else
      {ui: :alert, tone: :neutral, title: estimate.sent? ? "Waiting for a manager" : "With #{estimate.clerk.name}",
       description: estimate.sent? ? "Only a shop manager can approve or decline." : "Only #{estimate.clerk.name} can change this estimate."}
    end
  end

  def decision_form(estimate)
    problem = @decision&.errors&.full_messages&.first
    {ui: :card, title: "Your decision", description: "#{estimate.clerk.name} is asking for approval of #{money(estimate.total_cents)}.", children: [
      {ui: :form, id: "decision_form", url: estimate_decision_path(estimate), method: :post, data: {"focus-errors" => "true"}, children: [
        {ui: :stack, children: [
          ({ui: :error_summary, title: "Not declined yet", focus: true, errors: [{message: problem, field: "decision_note"}]} if problem),
          {ui: :hidden_field, name: "decision[revision]", value: estimate.revision.to_s},
          {ui: :textarea, id: "decision_note", name: "decision[note]", label: "Note to #{estimate.clerk.name}", hint: "Needed if you decline.",
           value: @decision&.note.to_s, error: problem, rows: 3, maxlength: 1000}.compact,
          {ui: :stack, gap: :sm, children: [
            {ui: :button, type: :submit, name: "decision[outcome]", value: "approved", label: "Approve #{money(estimate.total_cents)}",
             variant: :primary, icon: "check", full: true},
            {ui: :button, type: :submit, name: "decision[outcome]", value: "declined", label: "Decline", icon: "x", full: true}
          ]}
        ].compact}
      ]}
    ]}
  end

  def estimate_history(estimate)
    {ui: :card, title: "History", children: [
      {ui: :timeline, size: :sm, items: estimate.events.includes(:user).reverse.map do |event|
        title, tone, icon = EVENTS.fetch(event.action)
        {title:, tone:, icon:, timestamp: moment(event.created_at), meta: "#{event.user.name} · #{money(event.total_cents)}",
         description: event.note.presence}.compact
      end}
    ]}
  end
end
