module ApplicationHelper
  include BauplanUI::Helper

  # Pass node trees as children:, or a block for template output such as a
  # model-bound form. Both share the shell, heading and flash messages.
  def desk_page(title:, children: [], description: nil, actions: [], width: :wide, &body)
    content_for :title, title
    heading = {ui: :page_header, title:, description:, actions: actions.presence}.compact
    navigation = [
      ["dashboard", "Desk", root_path, "layout-grid"],
      ["loans", "Loans", loans_path, "calendar-clock"],
      ["tools", "Tools", tools_path, "boxes"],
      ["members", "Members", members_path, "users-round"],
      ["repairs", "Repairs", repairs_path, "list-checks"]
    ].map do |controller, label, href, icon|
      {label:, href:, icon:, primary: true, current: controller_name == controller}
    end
    shell = {
      ui: :app_shell, id: "toolroom", label: "navigation", width:,
      brand: {title: "Toolroom", detail: "Northbank Tool Library", icon: :package, href: root_path},
      header: [{ui: :text, role: :caption, text: Date.current.strftime("%A, %-d %B %Y")}],
      groups: [{links: navigation}],
      footer: [
        {ui: :person, label: current_operator.name, detail: current_operator.manager? ? "Manager" : "Desk staff"},
        {ui: :form, url: session_path, method: :delete, children: [
          {ui: :button, type: :submit, label: "Sign out", icon: "log-out", variant: :ghost, size: :sm}
        ]}
      ]
    }
    main = [heading, *messages, *children]
    return bauplan_ui(shell.merge(main:), scope: controller_name) unless body

    bauplan_ui(shell, scope: controller_name) do
      safe_join([*main.map { |node| bauplan_ui(node) }, capture(&body)])
    end
  end

  # All four registers use real GET forms. Loan views use links with counts;
  # keep that selection when searching, or when clearing just the query.
  def register_filters(resource, url:, query:, placeholder:, selection: nil, choices: nil, param: "view", clear: url)
    search = "Search #{resource}"
    filters = [{ui: :input, id: "#{resource}_q", type: :search, name: "q", label: search,
                value: query, maxlength: 100, placeholder:}]
    children = []
    if choices
      filters << {ui: :native_select, id: "#{resource}_#{param}", name: param, label: "Status",
                  value: selection || "all", options: choices.map { |value, label| {value:, label:} }}
    elsif selection
      children << {ui: :hidden_field, name: param, value: selection}
    end
    actions = [{ui: :button, type: :submit, label: "Search"}]
    actions << {ui: :link, label: "Clear", href: clear} if query.present? || (choices && selection)
    children << {ui: :filter_bar, label: search, filters:, secondary: actions}
    {ui: :form, id: "#{resource}-filters", url:, method: :get, children:}
  end

  def note_lines(value, empty: "—")
    lines = value.to_s.lines(chomp: true).reject(&:blank?)
    return {ui: :text, text: empty, role: :muted} if lines.empty?

    {ui: :stack, gap: :xs, children: lines.map { |line| {ui: :text, text: line} }}
  end

  def messages
    {notice: :positive, alert: :danger}.filter_map do |key, tone|
      {ui: :alert, title: flash[key], tone:} if flash[key].present?
    end
  end

  def problem_message(error)
    case [error.attribute, error.type]
    when [:tool, :blank] then "Choose a tool"
    when [:member, :blank] then "Choose a member"
    when [:issue, :blank] then "Describe what needs repair"
    when [:resolution, :blank] then "Describe how the tool was repaired"
    else error.full_message
    end
  end

  def field_error(record, attribute)
    record.errors.where(attribute).map { |error| problem_message(error) }.to_sentence.presence
  end

  def problems(record, fields: true)
    return [] if record.errors.empty?

    errors = record.errors.map do |error|
      attribute = error.attribute
      attribute = :"#{attribute}_id" if %i[tool member].include?(attribute)
      target = "#{record.model_name.param_key}_#{attribute}" if fields && attribute != :base
      {message: problem_message(error), field: target}.compact
    end
    [{ui: :error_summary, title: "Not saved", errors:, focus: true}]
  end

  def return_link(loan)
    {ui: :button, size: :sm, label: "Return #{loan.tool.code}", href: return_loan_path(loan)}
  end

  def day(date)
    date ? date.strftime("%-d %b %Y") : "—"
  end

  def due_cell(loan)
    {ui: :stack, gap: :xs, children: [
      {ui: :text, text: day(loan.due_on)},
      (status_badge(loan) if loan.due_on <= Date.current)
    ].compact}
  end

  def status_badge(record)
    label, tone = case record
    when Tool
      {"available" => ["Available", :positive], "on_loan" => ["On loan", :accent],
       "in_repair" => ["In repair", :warning], "retired" => ["Retired", :neutral]}.fetch(record.status.to_s)
    when Member
      record.suspended? ? ["Suspended", :warning] : ["Active", :positive]
    when Loan
      if record.returned_on
        ["Returned", :neutral]
      elsif record.overdue?
        ["Overdue", :danger]
      elsif record.due_on == Date.current
        ["Due today", :warning]
      else
        ["On loan", :accent]
      end
    when Repair
      record.completed_on ? ["Completed", :positive] : ["Open", :warning]
    end
    {ui: :badge, label:, tone:, dot: true}
  end
end
