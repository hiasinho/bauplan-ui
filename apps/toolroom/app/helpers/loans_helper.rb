module LoansHelper
  LOAN_VIEW_LABELS = {"open" => "On loan", "today" => "Due today", "overdue" => "Overdue", "returned" => "Returned"}.freeze
  LOAN_TABLE_LABELS = {"open" => "Tools on loan", "today" => "Due today", "overdue" => "Overdue loans", "returned" => "Returned loans"}.freeze

  def loan_filters(view:, query:, counts:)
    {ui: :stack, gap: :md, children: [
      {ui: :cluster, label: "Loan views", gap: :xs, children: LOAN_VIEW_LABELS.map { |key, label|
        {ui: :button, label: "#{label} (#{counts.fetch(key)})", size: :sm, variant: key == view ? :solid : :ghost,
         href: loans_path(view: key, q: query.presence), aria: ({current: "page"} if key == view)}.compact
      }},
      register_filters("loans", url: loans_path, query:, placeholder: "Tool, code or member",
                       selection: view, clear: loans_path(view: view))
    ]}
  end

  def loan_results(loans, view:, query:, page:, pages:)
    return [loan_empty(view, query)] if loans.empty?

    nodes = [loan_table(loans, view)]
    if pages > 1
      nodes << {ui: :pagination, mode: :pages, label: "Loan pages", page: page, pages: pages,
                href: loans_path(view: view, q: query.presence, page: "{page}")}
    end
    nodes
  end

  def loan_table(loans, view)
    returned = view == "returned"
    headers = [
      {label: "Tool", priority: :primary},
      {label: "Member", priority: :primary},
      {label: returned ? "Checked out" : "Due"},
      returned ? {label: "Returned"} : {label: "Action", hidden_label: true}
    ]

    {ui: :table, label: LOAN_TABLE_LABELS.fetch(view), hidden_label: true, presentation: :adaptive,
     headers: headers, rows: loans.map { |loan| loan_row(loan, returned) }}
  end

  def loan_row(loan, returned)
    cells = [
      {ui: :stack, gap: :none, children: [
        {ui: :link, label: loan.tool.name, href: loan_path(loan)},
        {ui: :text, text: loan.tool.code, role: :muted}
      ]},
      {ui: :link, label: loan.member.name, href: member_path(loan.member)}
    ]
    return cells + [loan_day(loan.checked_out_on), loan_day(loan.returned_on)] if returned

    cells + [due_cell(loan), return_link(loan)]
  end

  def loan_empty(view, query)
    if query.present?
      return {ui: :empty, title: "No matching loans", description: "Nothing here matches “#{query}”. Check the other loan views or clear the search.",
              actions: [{ui: :link, label: "Clear search", href: loans_path(view: view)}]}
    end

    title, description = {
      "open" => ["No tools on loan", "Loans appear here when a tool is checked out."],
      "today" => ["Nothing else due today", "See all open loans for later due dates."],
      "overdue" => ["Nothing is overdue", "Loans appear here the day after they are due."],
      "returned" => ["No returned loans yet", "Finished loans appear here."]
    }.fetch(view)
    {ui: :empty, title: title, description: description}
  end

  def loan_details(loan)
    contact = [loan.member.phone, loan.member.email].compact_blank.join(" · ").presence
    items = [
      {term: "Status", content: status_badge(loan)},
      {term: "Tool", content: {ui: :link, label: loan.tool.name, href: tool_path(loan.tool)}, detail: loan.tool.code},
      {term: "Member", content: {ui: :link, label: loan.member.name, href: member_path(loan.member)}, detail: contact}.compact,
      {term: "Checked out", value: day(loan.checked_out_on), detail: "By #{loan.operator.name}"},
      {term: "Due date", value: day(loan.due_on)}
    ]
    items << {term: "Returned", value: day(loan.returned_on)} if loan.returned_on
    items << {term: "Return note", value: loan.return_note} if loan.return_note.present?

    {ui: :description_list, items: items}
  end

  def loan_actions(loan)
    return [] if loan.returned_on

    [
      {ui: :button, label: "Return tool", variant: :primary, href: return_loan_path(loan)},
      ({ui: :button, label: "Check out another tool", href: new_loan_path(member_id: loan.member_id)} unless loan.member.suspended?)
    ].compact
  end

  # Explains why a tool or member named in the link was not preselected.
  def loan_prefill_alerts(tool, member)
    alerts = []
    if tool
      alerts << {ui: :alert, tone: :warning, title: "#{tool.name} cannot be checked out",
                 description: "It is #{loan_tool_state(tool)}. Choose another tool.",
                 actions: [{ui: :link, label: "View tool", href: tool_path(tool)}]}
    end
    if member
      alerts << {ui: :alert, tone: :warning, title: "#{member.name} is suspended",
                 description: "Suspended members cannot borrow tools. Choose another member.",
                 actions: [{ui: :link, label: "View member", href: member_path(member)}]}
    end
    alerts
  end

  # nil when the form can be used.
  def loan_form_blocker(tools, members)
    if tools.empty?
      {ui: :empty, title: "No tools available", description: "Every tool is on loan, in repair or retired.",
       actions: [{ui: :button, label: "View loans", href: loans_path}]}
    elsif members.empty?
      {ui: :empty, title: "No active members", description: "Add a member before checking out a tool.",
       actions: [{ui: :button, label: "Add member", variant: :primary, href: new_member_path}]}
    end
  end

  def loan_checkout_form(loan, tools:, members:)
    fresh = loan.errors.empty?

    {ui: :form, id: "new_loan", url: loans_path, method: :post, children: [
      {ui: :native_select, id: "loan_tool_id", name: "loan[tool_id]", label: "Tool", required: true,
       placeholder: "Choose a tool", options: loan_tool_options(tools, loan.tool), value: loan.tool&.id&.to_s,
       error: loan_error(loan, :tool, :tool_id), autofocus: fresh && loan.tool.nil?}.compact,
      {ui: :native_select, id: "loan_member_id", name: "loan[member_id]", label: "Member", required: true,
       placeholder: "Choose a member", options: loan_member_options(members, loan.member), value: loan.member&.id&.to_s,
       error: loan_error(loan, :member, :member_id), autofocus: fresh && loan.tool.present? && loan.member.nil?}.compact,
      {ui: :input, type: :date, id: "loan_due_on", name: "loan[due_on]", label: "Due date", required: true,
       min: Date.current.iso8601, value: loan.due_on&.iso8601, error: loan_error(loan, :due_on)}.compact,
      {ui: :cluster, children: [
        {ui: :button, type: :submit, variant: :primary, label: "Check out"},
        {ui: :link, label: "Cancel", href: loans_path}
      ]}
    ]}
  end

  def loan_return_form(loan, note:, needs_repair:, issue:)
    {ui: :form, id: "return_loan", url: close_loan_path(loan), method: :patch, children: [
      {ui: :textarea, id: "loan_return_note", name: "loan[return_note]", label: "Return note", rows: 3,
       hint: "Optional. Condition, missing parts or anything the next person should know.",
       value: note, error: loan_error(loan, :return_note)}.compact,
      {ui: :checkbox, id: "loan_needs_repair", name: "loan[needs_repair]", label: "Needs repair",
       hint: "Keeps the tool off the shelf until the repair is completed.", checked: needs_repair},
      {ui: :conditional, source: "loan_needs_repair", checked: true, children: [
        {ui: :textarea, id: "loan_issue", name: "loan[issue]", label: "Issue", rows: 3,
         hint: "What is wrong? Needed when the tool needs repair.", value: issue,
         error: loan_error(loan, :issue)}.compact
      ]},
      {ui: :cluster, children: [
        {ui: :button, type: :submit, variant: :primary, label: "Return tool"},
        {ui: :link, label: "Cancel", href: loan_path(loan)}
      ]}
    ]}
  end

  private

  def loan_day(date)
    {ui: :text, text: day(date)}
  end

  def loan_error(loan, *attributes)
    attributes.filter_map { |attribute| field_error(loan, attribute) }.uniq.to_sentence.presence
  end

  def loan_tool_state(tool)
    {"on_loan" => "on loan", "in_repair" => "in repair", "retired" => "retired"}.fetch(tool.status, "unavailable")
  end

  # A rejected choice stays visible and selected so its error makes sense.
  def loan_tool_options(tools, selected)
    options = tools.map { |tool| {value: tool.id.to_s, label: "#{tool.code} · #{tool.name}"} }
    return options if selected.nil? || tools.include?(selected)

    [{value: selected.id.to_s, label: "#{selected.code} · #{selected.name} (#{loan_tool_state(selected)})"}, *options]
  end

  def loan_member_options(members, selected)
    options = members.map { |member| {value: member.id.to_s, label: [member.name, member.email.presence].compact.join(" · ")} }
    return options if selected.nil? || members.include?(selected)

    [{value: selected.id.to_s, label: "#{selected.name} (suspended)"}, *options]
  end
end
