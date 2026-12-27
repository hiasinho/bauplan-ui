# frozen_string_literal: true
module BauplanUI
  # Resolves `attribute:` on a form control into the props Rails would have supplied: name, id, value,
  # label, hint, error and required. The result is an ordinary node, so the usual contract checks it.
  # Explicit props win over every default except name, which belongs to the attribute.
  class FormBinding
    include Messages

    TEXT = %w[input field textarea input_group input_otp].freeze
    CHOICE = %w[native_select combobox radio_group].freeze
    TOGGLE = %w[checkbox switch].freeze
    CONTROLS = FORM_CONTROLS
    UNAVAILABLE_LABEL_CONTROLS = BauplanUI::UNAVAILABLE_LABEL_CONTROLS
    OWN = %i[attribute attribute_end label_method value_method].freeze
    IDENTIFIER = /\A[a-z_][a-zA-Z0-9_]*\z/
    # Trees name the methods to call. Only declared attributes and readers the application defined are
    # dispatched: nothing inherited from Ruby or Rails, and never a persistence verb an app may override.
    DENIED = %w[destroy delete save update reload touch toggle increment decrement becomes dup clone freeze].freeze
    FRAMEWORK = /\A(?:Active(?:Record|Model|Support|Storage)|Action[A-Z]\w*|GlobalID)(?:::|\z)/
    TEMPORAL = {"date" => "%Y-%m-%d", "month" => "%Y-%m", "week" => "%G-W%V", "time" => "%H:%M",
                "datetime-local" => "%Y-%m-%dT%H:%M"}.freeze
    LABEL_METHODS = %w[to_label name title].freeze

    attr_reader :builder

    def initialize(builder)
      @builder = builder
      @readable = {}
      @related = {}
    end

    def object = builder.object

    def resolve(node, path = "$")
      BauplanUI.fail_at(path, "expected object with ui") unless node.is_a?(Hash)
      props = node.transform_keys(&:to_sym)
      ui = props[:ui].to_s
      BauplanUI.unknown("#{path}.ui", ui, CONTROLS) unless CONTROLS.include?(ui)
      ui = "native_select" if ui == "select"
      attr = identifier(props[:attribute], "#{path}.attribute")
      BauplanUI.fail_at("#{path}.name", "comes from attribute #{attr}; remove name") if props.key?(:name)
      out = {ui: ui}.merge(props.except(:ui, *OWN))
      out[:id] = id_for(attr) unless out.key?(:id)
      return hidden(out, attr, path) if ui == "hidden_field"
      out[:label] = label_for(attr) unless out.key?(:label)
      {hint: hint_for(attr), error: error_for(attr), required: required?(attr) || nil}.each do |key, value|
        out[key] = value if value && !out.key?(key) && accepts?(ui, key)
      end
      if ui == "file_upload" || (ui == "input" && out[:type].to_s == "file")
        # Active Storage decides multiple and whether a kept file already satisfies required.
        out = FormUploads.resolve(builder, attr.to_sym, out, path)
        return out.merge(name: name_for(attr, multiple: out[:multiple] == true))
      end
      out[:name] = name_for(attr, multiple: ui == "multi_select")
      # Belongs to the binding, not the rendered node. Other controls reject it as an unknown prop.
      if UNAVAILABLE_LABEL_CONTROLS.include?(ui) && out.key?(:unavailable_label)
        BauplanUI.check(out.delete(:unavailable_label), :text, "#{path}.unavailable_label")
      end
      if TEXT.include?(ui) then text(out, attr, path)
      elsif CHOICE.include?(ui) then choice(out, attr, props, path)
      elsif ui == "multi_select" then choices(out, attr, props, path)
      elsif TOGGLE.include?(ui) then toggle(out, attr, props, path)
      else dates(out, attr, props, path)
      end
      out
    end

    def id_for(attribute, *suffixes) = builder.field_id(attribute, *suffixes).to_s
    def name_for(attribute, multiple: false) = builder.field_name(attribute, multiple: multiple).to_s

    # helpers.label.<model>.<attribute>, then the model's own name for it. A foreign key or *_ids
    # attribute falls back to the name of its association.
    def label_for(attribute)
      attr = attribute.to_s
      found = translate("label", [attr])
      return found if found
      klass = object&.class
      return attr.humanize unless klass.respond_to?(:human_attribute_name)
      related = association(attr)
      klass.human_attribute_name(attr, **(related ? {default: klass.human_attribute_name(related.name)} : {}))
    end

    def hint_for(attribute) = translate("hint", error_keys(attribute.to_s))

    # Rails reports a missing belongs_to on the association, not on the foreign key the control submits.
    def error_keys(attribute)
      attr = attribute.to_s
      [attr, association(attr)&.name&.to_s].compact.uniq
    end

    def errors_for(attribute)
      return [] unless object.respond_to?(:errors)
      error_keys(attribute).flat_map { |key| object.errors[key] }.map(&:to_s).reject { |m| m.strip.empty? }.uniq
    end

    def error_for(attribute)
      messages = errors_for(attribute)
      messages.to_sentence.upcase_first unless messages.empty?
    end

    # Only a presence validation that always runs for this record marks the control required.
    def required?(attribute)
      klass = object&.class
      return false unless klass.respond_to?(:validators_on)
      error_keys(attribute).any? do |key|
        klass.validators_on(key).any? { |validator| validator.kind == :presence && always?(validator.options) }
      end
    end

    private

    def identifier(value, path)
      return value.to_s if (value.is_a?(String) || value.is_a?(Symbol)) && IDENTIFIER.match?(value.to_s)
      BauplanUI.fail_at(path, "expected an attribute name, got #{value.inspect}")
    end

    def accepts?(ui, key)
      spec = BauplanUI.registry.fetch(ui)
      spec[:required].key?(key) || spec[:optional].key?(key)
    end

    def always?(options)
      return false if options[:allow_nil] || options[:allow_blank] || options.key?(:unless)
      # belongs_to guards its own required check with a condition that still demands a value.
      return false if options.key?(:if) && options[:message] != :required
      on = Array(options[:on])
      saved = object.respond_to?(:persisted?) && object.persisted?
      on.empty? || on.include?(saved ? :update : :create)
    end

    def translate(kind, names)
      @scopes ||= begin
        klass = object&.class
        nested = builder.object_name.to_s.gsub(/\[(.*)_attributes\]\[\d+\]/, '.\1')
        [nested, (klass.model_name.i18n_key.to_s if klass.respond_to?(:model_name))].compact.reject(&:empty?).uniq
      end
      @scopes.product(names).each do |scope, name|
        found = I18n.t("helpers.#{kind}.#{scope}.#{name}", default: "")
        return found.to_s if found.is_a?(String) && !found.strip.empty?
      end
      nil
    end

    # The belongs_to behind a foreign key, or the collection behind *_ids.
    def association(attr, klass = object&.class)
      return unless klass.respond_to?(:reflect_on_all_associations)
      @related.fetch([klass, attr]) do |key|
        @related[key] = klass.reflect_on_all_associations.find do |r|
          r.belongs_to? ? r.foreign_key.to_s == attr : r.collection? && "#{r.name.to_s.singularize}_ids" == attr
        end
      end
    end

    def readable?(target, name)
      @readable.fetch([target.class, name]) do |key|
        @readable[key] = IDENTIFIER.match?(name) && !DENIED.include?(name) && target.respond_to?(name) &&
          (declared?(target, name) || application_reader?(target, name))
      end
    end

    def declared?(target, name)
      klass = target.class
      (name == "_destroy" && target.respond_to?(:marked_for_destruction?)) ||
        (target.respond_to?(:has_attribute?) && target.has_attribute?(name)) ||
        (klass.respond_to?(:attribute_names) && klass.attribute_names.include?(name)) ||
        (klass.respond_to?(:attribute_aliases) && klass.attribute_aliases.key?(name)) ||
        (klass.respond_to?(:reflect_on_association) && !klass.reflect_on_association(name).nil?) ||
        (klass.respond_to?(:reflect_on_attachment) && !klass.reflect_on_attachment(name).nil?) ||
        !association(name, klass).nil?
    end

    def application_reader?(target, name)
      reader = target.public_method(name)
      owner = reader.owner
      reader.arity.zero? && ![Object, Kernel, BasicObject].include?(owner) && !FRAMEWORK.match?(owner.name.to_s)
    rescue NameError
      false
    end

    def read(attr, path, raw: false)
      target = object
      return if target.nil?
      unless readable?(target, attr)
        names = target.class.respond_to?(:attribute_names) ? target.class.attribute_names : []
        BauplanUI.unknown("#{path}.attribute", attr, names) unless names.empty? || target.respond_to?(attr)
        BauplanUI.fail_at("#{path}.attribute", "#{attr} is not a readable attribute of #{target.class.name}")
      end
      before = "#{attr}_before_type_cast"
      from_user = "#{attr}_came_from_user?"
      # Like Rails, redisplay what the user typed, such as "abc" in a number field.
      if raw && target.respond_to?(before) && (!target.respond_to?(from_user) || target.public_send(from_user))
        target.public_send(before)
      else
        target.public_send(attr)
      end
    end

    def string(value)
      case value
      when String then value
      when Symbol, Integer, true, false then value.to_s
      when Float then value.to_s if value.finite?
      when Numeric then value.class.name == "BigDecimal" ? value.to_s("F") : value.to_s
      else value.to_s if value.respond_to?(:strftime)
      end
    end

    def hidden(out, attr, path)
      value = out.fetch(:value) { read(attr, path, raw: true) }
      out[:value] = value.nil? ? "" : string(value)
      BauplanUI.fail_at("#{path}.value", "expected a scalar hidden field value") unless out[:value]
      # Rails records an explicit nested ID through this helper. Discard its
      # markup so fields_for and BauplanUI submit just one copy of the ID.
      builder.hidden_field(:id, value: out[:value]) if attr == "id" && builder.options[:parent_builder]
      out.merge(name: name_for(attr))
    end

    def text(out, attr, path)
      type = out[:type].to_s
      return if out.key?(:value) || type == "password"
      value = read(attr, path, raw: true)
      if TEMPORAL.key?(type) && value.respond_to?(:strftime)
        seconds = TEMPORAL[type].end_with?("%M") && value.respond_to?(:sec) && !value.sec.zero?
        value = value.strftime(seconds ? "#{TEMPORAL[type]}:%S" : TEMPORAL[type])
      end
      value = string(value)
      return if value.nil? || value.empty?
      if out[:ui] == "input_otp"
        length = out[:length].is_a?(Integer) ? out[:length] : 6
        chars = out.fetch(:mode, "numeric").to_s == "numeric" ? "0-9" : "A-Za-z0-9"
        return unless value.match?(/\A[#{chars}]{1,#{length}}\z/)
      end
      out[:value] = value
    end

    def choice(out, attr, props, path)
      options, records = options_for(attr, props, path)
      out[:options] = options
      return if out.key?(:value)
      current = read(attr, path)
      # Rails casts a submitted "" to nil for numbers, booleans, dates, enums and foreign keys, so a
      # native select redisplays either one as the "" option when the application offers it.
      if out[:ui] == "native_select" && object && (current.nil? || current == "") &&
          options.any? { |option| option.is_a?(Hash) && option[:value] == "" }
        return out[:value] = ""
      end
      value = string(current)
      return if value.nil? || value.strip.empty?
      keep_stale(options, [value], attr, props, records)
      out[:value] = value
    end

    def choices(out, attr, props, path)
      options, records = options_for(attr, props, path)
      out[:options] = options
      return if out.key?(:values)
      values, held = members(read(attr, path), props, path)
      keep_stale(options, values, attr, props, records || held)
      out[:values] = values unless values.empty?
    end

    # The member values, and whether any of them came from a record.
    def members(value, props, path)
      records = false
      list = value.is_a?(Hash) ? [] : Array(value)
      values = list.filter_map do |item|
        text = string(item)
        next text if text || item.nil? || item.is_a?(Enumerable)
        records = true
        record_value(item, props, path)
      end
      [values.reject { |item| item.strip.empty? }.uniq, records]
    end

    # A saved or submitted value missing from the offered options, such as an archived record, stays
    # selected and enabled. Otherwise an unrelated edit would silently replace it. Rails still validates it.
    def keep_stale(options, values, attr, props, records)
      # Do not fetch records or expose labels outside the application's option scope.
      missing = values - options.filter_map { |option| option[:value] if option.is_a?(Hash) }
      return if missing.empty?
      label = props[:unavailable_label] || (ui_t("native_select.unavailable") if records || record_key?(attr))
      missing.each.with_index(1) do |value, number|
        # Several unavailable members of one list still need distinct names.
        text = label && missing.length > 1 ? "#{label} (#{number})" : label
        options << {value: value, label: text || choice_label(attr, value)}
      end
    end

    # A record key says nothing to a reader. Any other saved value, such as a retired status, does.
    def record_key?(attr) = !enum(attr) && (!association(attr).nil? || attr.match?(/_ids?\z/))

    def toggle(out, attr, props, path)
      on = out.fetch(:value, "1").to_s
      value = read(attr, path)
      if value.respond_to?(:to_ary)
        # One box per member of an array attribute: Rails array name, one id per value, no per-box required.
        out[:name] = name_for(attr, multiple: true)
        out[:id] = id_for(attr, on.gsub(/[^-\w]/, "_")) unless props.key?(:id)
        out.delete(:required) unless props.key?(:required)
        value = members(value, props, path).first.include?(on)
      end
      return if out.key?(:checked)
      out[:checked] = case value
      when true, false then value
      when nil then false
      when String then value == on
      else value.respond_to?(:to_i) && value.to_i == on.to_i
      end
    end

    def dates(out, attr, props, path)
      {value: attr, value_end: props[:attribute_end]}.each do |key, name|
        next if name.nil?
        name = identifier(name, "#{path}.attribute_end")
        out[key == :value ? :name : :name_end] = name_for(name)
        next if out.key?(key)
        value = read(name, path)
        value = value.to_date if !value.is_a?(String) && value.respond_to?(:to_date)
        value = value.respond_to?(:iso8601) ? value.iso8601 : value.to_s
        out[key] = value if value.match?(/\A\d{4}-\d{2}-\d{2}\z/) && Date.valid_date?(*value.split("-").map(&:to_i))
      end
    end

    # Options may be a list of values, Rails [label, value] pairs, BauplanUI option records, a BauplanUI
    # value => label map, or model records. An enum attribute supplies its own keys. Also tells whether
    # records were offered, so the attribute holds a record key whatever its name.
    def options_for(attr, props, path)
      source = props.fetch(:options) { enum(attr)&.keys }
      source = source.map { |value, label| {value: value, label: label} } if source.is_a?(Hash)
      unless !source.nil? && source.respond_to?(:to_a) && !source.is_a?(String)
        BauplanUI.fail_at("#{path}.options", "expected a list, a value => label map or records")
      end
      records = source.respond_to?(:klass)
      options = source.to_a.map do |item|
        case item
        when Hash
          next item unless item.keys.all? { |key| key.respond_to?(:to_sym) }
          record = item.transform_keys(&:to_sym)
          record[:value] = string(record[:value]) || record[:value]
          record.merge(label: string(record[:label]) || record[:label] || choice_label(attr, record[:value]))
        when Array
          label, value, extra = item
          value = string(item.length == 1 ? label : value)
          option = {value: value, label: string(label) || choice_label(attr, value)}
          extra.is_a?(Hash) && extra[:disabled] ? option.merge(disabled: true) : option
        else
          if (value = string(item)) || item.nil?
            {value: value, label: choice_label(attr, value)}
          else
            records = true
            value = record_value(item, props, path)
            {value: value, label: record_label(item, props, path) || value}
          end
        end
      end
      [options, records]
    end

    def enum(attr)
      klass = object&.class
      klass.defined_enums[attr] if klass.respond_to?(:defined_enums)
    end

    def choice_label(attr, value)
      return value unless value.is_a?(String) && enum(attr)&.key?(value)
      klass = object.class
      I18n.t("#{klass.i18n_scope}.attributes.#{klass.model_name.i18n_key}.#{attr.pluralize}.#{value}", default: value.humanize)
    end

    def record_value(record, props, path)
      string(record_call(record, props[:value_method] || "id", "#{path}.value_method"))
    end

    def record_label(record, props, path)
      method = props[:label_method] || LABEL_METHODS.find { |name| readable?(record, name) }
      if method.nil?
        BauplanUI.fail_at("#{path}.label_method", "required for #{record.class.name} records without a name")
      end
      label = string(record_call(record, method, "#{path}.label_method"))
      label unless label.nil? || label.strip.empty?
    end

    def record_call(record, method, path)
      return method.call(record) if method.respond_to?(:call)
      name = identifier(method, path)
      return record.public_send(name) if readable?(record, name)
      BauplanUI.fail_at(path, "#{name} is not a readable attribute of #{record.class.name}")
    end
  end
end
