# frozen_string_literal: true
module BauplanUI
  FORM_CONTROLS = %w[input field textarea input_group input_otp select native_select combobox radio_group
                     multi_select checkbox switch date_picker file_upload hidden_field].freeze
  FORM_CONTRACT = {
    context: 'Rails only: bauplan_ui_form(tree, model: record) or form_with model: record, builder: BauplanUI::FormBuilder',
    controls: FORM_CONTROLS, property: 'attribute',
    inferred: %w[name id label value checked values hint error required],
    options: {choices: ['values', '[label, value] pairs', 'value => label', 'option records', 'model collection'],
              records: {value_method: 'id', label_method: 'to_label, name or title'}},
    date_picker: {attribute_end: 'second attribute for range mode'},
    hidden_field: 'Standalone: name and string value (empty allowed). With attribute, infer Rails name, ID and value only. Use f.bauplan_ui(ui: :hidden_field, attribute: :project_id); f.hidden_field remains native Rails.',
    uploads: {direct_upload: 'bool; use on bound file_upload or input with type file'},
    rules: ['Use attribute instead of name. Explicit props override defaults. Use trusted application-authored trees only.',
            'A bound select uses native_select. Supply options at render time; Rails records may use label_method and value_method.',
            'Use direct_upload: true with Active Storage JS for direct uploads.',
            'Run the actual helper in a Rails view test to validate bindings; standalone render/check requires resolved nodes.'],
    example: {ui: 'input', attribute: 'name'},
    fields_for: {association: 'nested attributes association', children: 'template repeated for each Rails child builder'},
    error_summary: 'Omit errors to show model errors when present. Optional title, focus and fields (attribute to DOM id).'
  }.freeze

  # Per render, never global. The same context follows slots, records and recipe
  # expansion, switching builders only at a Rails fields_for boundary.
  class FormContext
    def initialize(builder, hidden_ids = [])
      @builder, @hidden_ids = builder, hidden_ids
    end

    def render(node, scope: nil, rails_view: nil)
      scope ||= "form-#{SecureRandom.hex(6)}"
      root = BauplanUI.normalize(node, form: self)
      html = root ? View.new(root, scope: scope, rails_view: rails_view).call : ''
      [html, *@hidden_ids].join.html_safe
    end

    def bind(node, path)
      ui = node[:ui].to_s
      if node.key?(:attribute) && FORM_CONTROLS.include?(ui)
        @resolver ||= FormBinding.new(@builder)
        node = @resolver.resolve(node.merge(ui: ui), path)
      elsif ui == 'error_summary' && !node.key?(:errors)
        return summary(node, path)
      end
      @builder.multipart = true if ui == 'file_upload' || (ui == 'input' && node[:type].to_s == 'file')
      node
    end

    def nested(node, path, allowed)
      keys = %i[ui association children gap]
      (node.keys - keys).each { |k| BauplanUI.unknown("#{path}.#{k}", k, keys) }
      name = node[:association].to_s
      unless name.match?(/\A[a-z_]\w*\z/) && @builder.object.respond_to?("#{name}_attributes=")
        BauplanUI.fail_at("#{path}.association", 'expected a nested attributes association')
      end
      unless node[:children].is_a?(Array) && !node[:children].empty?
        BauplanUI.fail_at("#{path}.children", 'expected a nonempty child template')
      end
      stack = BauplanUI.normalize(node.slice(:gap).merge(ui: 'stack', children: []), path, allowed: allowed)
      groups = stack[:children]
      # Rails owns child indices and emits hidden IDs for persisted records. Only
      # that capture is appended to the form; no raw HTML enters the node tree.
      ids = @builder.fields_for(name) do |child|
        context = self.class.new(child, @hidden_ids)
        group = {ui: 'stack', children: node[:children]}
        groups << BauplanUI.normalize(group, "#{path}[#{groups.length}]", allowed: allowed, form: context)
        ''.html_safe
      end
      @hidden_ids << ids if ids.present?
      stack unless groups.empty?
    end

    private

    def summary(node, path)
      object = @builder.object
      BauplanUI.fail_at(path, 'model error summary requires an object with errors') unless object.respond_to?(:errors)
      fields = node.fetch(:fields, {})
      BauplanUI.fail_at("#{path}.fields", 'expected attribute to id map') unless fields.is_a?(Hash)
      fields = fields.transform_keys(&:to_s)
      fields.each { |attr, id| BauplanUI.check(id, :id, "#{path}.fields.#{attr}") }
      errors = object.errors.map do |error|
        attr = error.attribute.to_s
        id = fields[attr]
        if !id && attr != 'base' && attr.match?(/\A\w+\z/)
          reflection = object.class.reflect_on_association(attr.to_sym) if object.class.respond_to?(:reflect_on_association)
          attr = reflection.foreign_key if reflection&.belongs_to?
          attr = "#{reflection.name.to_s.singularize}_ids" if reflection&.collection?
          id = @builder.field_id(attr)
        end
        {field: id, message: error.full_message}.compact
      end
      if errors.empty?
        # Check the template even on initial GET, before the first failed save.
        BauplanUI.normalize({title: 'Errors'}.merge(node.except(:fields), errors: [{message: 'Error'}]), path)
        return
      end
      title = I18n.t('bauplan_ui.error_summary', count: errors.size, default: 'Check the following fields')
      {title: title}.merge(node.except(:fields), errors: errors)
    end
  end
end
